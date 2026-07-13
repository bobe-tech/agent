import { compute_features } from '../market/features.js';
import { crsi_min_from_samples } from '../market/crsi-min.js';
import { sma, sma_prev } from '../market/indicators.js';
import { adds_count, can_close_profitably } from '../trading/position.js';
import type { Strategy, StrategyInput, Decision } from './types.js';
import type { Features } from '../market/types.js';

export interface NoStopDcaParams {
  side_mode: 'long';
  sizes_usd: number[];
  adx_mult_threshold: number;
  adx_mult_lo: number;
  adx_mult_hi: number;
  avg2_atr_mult: number;
  crsi_buy: number;
  crsi_window_hours: number;
  high_window_hours: number;
  crsi_rsi_period: number;
  crsi_streak_period: number;
  crsi_rank_period: number;
  max_adds: number;
  // Опц. смягчение «мешков» (по умолчанию выключены — текущее поведение):
  entry_sma_bars?: number;       // фильтр УРОВНЯ: не открывать лонг, когда цена ниже SMA закрытий за N баров
  entry_sma_slope_bars?: number; // фильтр РЕЖИМА: не открывать лонг, когда SMA(N) не растёт (тренд не вверх)
  entry_sma_slope_lag?: number;  // на сколько баров назад сравнивать SMA для наклона (по умолчанию = entry_sma_slope_bars)
  stop_loss_pct?: number;        // катастрофный стоп: закрыть позицию в минус при просадке ≥ N% от средней
}

function features_of(input: StrategyInput<NoStopDcaParams>): Features {
  const p = input.params;
  return compute_features(input.candles, {
    now_sec: input.now,
    period: 3600,
    crsi_periods: { rsi_period: p.crsi_rsi_period, streak_period: p.crsi_streak_period, rank_period: p.crsi_rank_period },
    adx_mult: { threshold: p.adx_mult_threshold, lo: p.adx_mult_lo, hi: p.adx_mult_hi },
    high_window_hours: p.high_window_hours,
    crsi_window_hours: p.crsi_window_hours,
  });
}

export const no_stop_dca: Strategy<NoStopDcaParams> = {
  name: 'no-stop-dca',
  required_history: 400, // нужно ≥~384 H1-баров (≈16 закрытых суток): дневной ATR-14 требует ≥15 закрытых дневных баров; с запасом хватает и для CRSI rank_period
  decide(input: StrategyInput<NoStopDcaParams>): Decision {
    const p = input.params;
    const f = features_of(input);
    // crsi_min = минимум сохранённых живых отсчётов CRSI за окно (как в исходной стратегии).
    const crsi_min = crsi_min_from_samples(input.crsi_samples, input.now, p.crsi_window_hours);
    // Снимок несёт фактический crsi_min (вычисленный из отсчётов), а не из compute_features.
    const snapshot: Features = { ...f, crsi_min };
    const hold = (reason: string): Decision => ({ action: 'HOLD', reason, features_snapshot: snapshot });

    // CRSI пересёк линию вверх: окно опускалось ниже crsi_buy и текущее значение вернулось на/выше неё.
    const crossing = crsi_min != null && f.crsi != null && crsi_min < p.crsi_buy && p.crsi_buy <= f.crsi;

    // Warmup (strategy.md §1): без hv/dv/adx_mult/crsi/live_close пороги не вычислить → HOLD на всём (вход и усреднение).
    if (f.hv == null || f.dv == null || f.adx_mult == null || f.live_close == null || f.crsi == null) {
      return hold('warmup: индикаторы ещё не готовы (нужны hv, dv, adx_mult, crsi)');
    }

    // Нет позиции → только OPEN_LONG.
    if (!input.position) {
      // Закрытые бары (без формирующегося) для SMA-фильтров — как в compute_features. Считаем один раз.
      if (p.entry_sma_bars || p.entry_sma_slope_bars) {
        const last = input.candles[input.candles.length - 1];
        const forming = last != null && input.now < last.ts + 3600;
        const closed_bars = forming ? input.candles.slice(0, -1) : input.candles;

        // Фильтр УРОВНЯ (опц.): не открываем лонг, когда цена ниже своей трендовой SMA.
        // Мало истории (sma==null) → фильтр не применяется.
        if (p.entry_sma_bars) {
          const trend_sma = sma(closed_bars, p.entry_sma_bars);
          if (trend_sma != null && f.live_close < trend_sma) {
            return hold(`фильтр тренда: цена ${f.live_close} ниже MA${p.entry_sma_bars} ${trend_sma.toFixed(2)} — вход подавлен`);
          }
        }

        // Фильтр РЕЖИМА (опц.): не открываем лонг, когда SMA(N) не растёт (сравнение SMA сейчас vs SMA
        // lag баров назад). В даунтренде сама средняя падает → ворота закрыты весь спад, а не мелькают на
        // отскоках (в отличие от фильтра уровня). Мало истории (sma==null) → фильтр не применяется.
        if (p.entry_sma_slope_bars) {
          const n = p.entry_sma_slope_bars;
          const lag = p.entry_sma_slope_lag ?? n;
          const now_ma = sma(closed_bars, n);
          const prev_ma = sma_prev(closed_bars, n, lag);
          if (now_ma != null && prev_ma != null && now_ma <= prev_ma) {
            return hold(`фильтр режима: MA${n} не растёт (${prev_ma.toFixed(2)}→${now_ma.toFixed(2)}) — вход подавлен`);
          }
        }
      }
      if (f.high_24h == null || f.high_24h <= 0) return hold('нет high_24h');
      const entry_drop_pct = ((f.high_24h - f.live_close) / f.high_24h) * 100;
      const entry_gate = f.hv * f.adx_mult;
      if (entry_drop_pct >= entry_gate && crossing) {
        return {
          action: 'OPEN_LONG',
          size_usd: p.sizes_usd[0],
          price: input.quote.ask,
          expected_move_pct: f.hv * f.adx_mult,
          reason: `вход: просадка ${entry_drop_pct.toFixed(2)}% ≥ ${entry_gate.toFixed(2)}% и CRSI-кроссинг`,
          features_snapshot: snapshot,
        };
      }
      // Поясняем конкретный блокер входа: недостаточная просадка ИЛИ отсутствие CRSI-кроссинга.
      if (entry_drop_pct < entry_gate) {
        return hold(`нет входа: просадка ${entry_drop_pct.toFixed(2)}% < порог ${entry_gate.toFixed(2)}%`);
      }
      const crsi_min_str = crsi_min == null ? 'н/д' : crsi_min.toFixed(1);
      return hold(
        `нет входа: просадка ${entry_drop_pct.toFixed(2)}% ≥ ${entry_gate.toFixed(2)}%, но нет CRSI-кроссинга `
        + `(нужно crsi_min ${crsi_min_str} < crsi_buy ${p.crsi_buy} ≤ crsi ${f.crsi.toFixed(1)})`,
      );
    }

    // Есть позиция → CLOSE(TP) или ADD.
    const position = input.position;
    if (position.error) return hold('позиция в ошибке — ожидает человека');
    const opened_price = position.opened_price;
    if (opened_price == null || opened_price <= 0) return hold('нет средней цены позиции');

    // Тейк-профит: bid ≥ opened_price·(1 + hv·adx_mult/100) и net>0.
    const tp_price = opened_price * (1 + (f.hv * f.adx_mult) / 100);
    if (input.quote.bid >= tp_price && can_close_profitably(position, input.quote.bid)) {
      return {
        action: 'CLOSE',
        price: input.quote.bid,
        reason: `тейк-профит: bid ${input.quote.bid} ≥ цель ${tp_price.toFixed(6)}`,
        features_snapshot: snapshot,
      };
    }

    // Усреднение (взаимоисключимо с CLOSE: требует цену ниже средней). dv не null после warmup.
    const ac = adds_count(position.orders);
    const dd_pct = ((opened_price - f.live_close) / opened_price) * 100;
    const tp_str = `тейк-профит не достигнут (bid ${input.quote.bid} < цель ${tp_price.toFixed(6)})`;

    // Катастрофный стоп-лосс (опц.): режем позицию В МИНУС при просадке ≥ порога, в обход проверки
    // прибыльности (осознанно реализуем убыток). Проверяется после TP и перед усреднением.
    if (p.stop_loss_pct != null && dd_pct >= p.stop_loss_pct) {
      return {
        action: 'CLOSE',
        price: input.quote.bid,
        reason: `стоп-лосс: просадка ${dd_pct.toFixed(2)}% ≥ ${p.stop_loss_pct}% — режем в минус`,
        features_snapshot: snapshot,
      };
    }

    if (ac < p.max_adds) {
      const next = ac + 1; // 1 → avg1, 2 → avg2 (глубже)
      const threshold = next === 1 ? f.dv * f.adx_mult : p.avg2_atr_mult * f.dv * f.adx_mult;
      if (dd_pct >= threshold && crossing) {
        return {
          action: 'ADD',
          size_usd: p.sizes_usd[next],
          price: input.quote.ask,
          reason: `усреднение avg${next}: просадка ${dd_pct.toFixed(2)}% ≥ ${threshold.toFixed(2)}% и CRSI-кроссинг`,
          features_snapshot: snapshot,
        };
      }
      // Поясняем блокер усреднения: недостаточная просадка ИЛИ отсутствие CRSI-кроссинга.
      if (dd_pct < threshold) {
        return hold(`держим: avg${next} — просадка ${dd_pct.toFixed(2)}% < порог ${threshold.toFixed(2)}%; ${tp_str}`);
      }
      return hold(`держим: avg${next} — просадка ${dd_pct.toFixed(2)}% ≥ ${threshold.toFixed(2)}%, но нет CRSI-кроссинга; ${tp_str}`);
    }

    return hold(`держим: лимит усреднений исчерпан (adds ${ac}/${p.max_adds}); ${tp_str}`);
  },
};
