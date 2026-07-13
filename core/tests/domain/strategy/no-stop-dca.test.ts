import { describe, it, expect } from 'vitest';
import { no_stop_dca, type NoStopDcaParams } from '../../../domain/strategy/no-stop-dca.js';
import type { Quote } from '../../../domain/market/types.js';
import type { DomainPosition, DomainOrder } from '../../../domain/trading/types.js';
import { candles, long_series, young_series, shallow_dip, deep_dip, rising_series, falling_series } from '../../helpers/candles.js';

const params: NoStopDcaParams = {
  side_mode: 'long', sizes_usd: [100, 200, 400],
  adx_mult_threshold: 30, adx_mult_lo: 1, adx_mult_hi: 1.3,
  avg2_atr_mult: 2, crsi_buy: 20, crsi_window_hours: 3, high_window_hours: 24,
  crsi_rsi_period: 3, crsi_streak_period: 2, crsi_rank_period: 100, max_adds: 2,
};

function pos(over: Partial<DomainPosition>): DomainPosition {
  return { pair: 'TEST/USDT', side: 'LONG', status: 'active', orders: [],
    opened_size: 1, opened_amount: 100, opened_price: 100, closed_size: null, closed_amount: null,
    closed_price: null, realized_pnl_usd: null, realized_pnl_pct: null, error: false, ...over };
}

// Исполненная нога позиции (для подсчёта adds_count).
function filled_order(id: string, action: 'open' | 'add'): DomainOrder {
  return { id, action, status: 'filled', requested_size: null, requested_amount: null,
    requested_price: null, filled_size: 1, filled_amount: 100, filled_price: 100, ts: 0 };
}

describe('no_stop_dca', () => {
  it('warmup: недостаточно истории → HOLD', () => {
    const bars = candles([10, 11, 12]);
    const now = bars[bars.length - 1]!.ts + 60;
    const quote: Quote = { bid: 12, ask: 12 };
    const d = no_stop_dca.decide({ candles: bars, quote, position: null, params, now, crsi_samples: [] });
    expect(d.action).toBe('HOLD');
  });

  it('нет позиции, нет сигнала входа → HOLD (features_snapshot заполнен)', () => {
    // достаточно истории, но без падения/CRSI-кроссинга
    const bars = candles(Array.from({ length: 200 }, (_, i) => 100 + i));
    const now = bars[bars.length - 1]!.ts + 60;
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 299, ask: 300 }, position: null, params, now, crsi_samples: [] });
    expect(d.action).toBe('HOLD');
    expect(d.features_snapshot).toBeDefined();
  });

  it('CLOSE: bid выше средней с запасом → тейк-профит', () => {
    // ≥15 закрытых дней (420 H1-баров) → dv != null, иначе сработал бы warmup-гейт по dv.
    const bars = candles(Array.from({ length: 420 }, (_, i) => 100 + (i % 3)));
    const now = bars[bars.length - 1]!.ts + 60;
    const position = pos({ opened_price: 100, opened_size: 1, opened_amount: 100 });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 130, ask: 131 }, position, params, now, crsi_samples: [] });
    expect(d.action).toBe('CLOSE');
    expect(d.price).toBe(130);
  });

  it('CLOSE не выдаётся при net<=0 (bid ниже средней)', () => {
    const bars = candles(Array.from({ length: 420 }, (_, i) => 100 + (i % 3)));
    const now = bars[bars.length - 1]!.ts + 60;
    const position = pos({ opened_price: 100, opened_size: 1, opened_amount: 100 });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 95, ask: 96 }, position, params, now, crsi_samples: [] });
    expect(d.action).not.toBe('CLOSE');
  });

  it('OPEN_LONG: просадка от high_24h ≥ hv·adx_mult и CRSI-кроссинг вверх → вход по ask', () => {
    const bars = candles(long_series(shallow_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    // Кроссинг задаётся явно: сохранённый отсчёт crsi=5 < crsi_buy=20 при текущем live crsi ≥ crsi_buy.
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 89, ask: 89.5 }, position: null, params, now,
      crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('OPEN_LONG');
    expect(d.size_usd).toBe(100);
    expect(d.price).toBe(89.5);
  });

  it('ADD(avg1): просадка ≥ dv·adx_mult и CRSI-кроссинг → докупка sizes_usd[1] по ask', () => {
    const bars = candles(long_series(shallow_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    // adds_count=0 (только open) → next=1 → порог avg1 = dv·adx_mult.
    const position = pos({ opened_price: 100, opened_size: 1, opened_amount: 100,
      orders: [filled_order('o1', 'open')] });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 89, ask: 89.5 }, position, params, now,
      crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('ADD');
    expect(d.size_usd).toBe(200);
    expect(d.price).toBe(89.5);
  });

  it('ADD(avg2 глубже): просадка ≥ avg2_atr_mult·dv·adx_mult и CRSI-кроссинг → докупка sizes_usd[2]', () => {
    const bars = candles(long_series(deep_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    // adds_count=1 (open+add) → next=2 → порог avg2 = avg2_atr_mult·dv·adx_mult (глубже).
    const position = pos({ opened_price: 100, opened_size: 2, opened_amount: 200,
      orders: [filled_order('o1', 'open'), filled_order('o2', 'add')] });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 70, ask: 70.5 }, position, params, now,
      crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('ADD');
    expect(d.size_usd).toBe(400);
    expect(d.price).toBe(70.5);
  });

  it('ADD не выдаётся при достижении max_adds → HOLD', () => {
    const bars = candles(long_series(deep_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    // adds_count=2 = max_adds → докупки запрещены.
    const position = pos({ opened_price: 100, opened_size: 3, opened_amount: 300,
      orders: [filled_order('o1', 'open'), filled_order('o2', 'add'), filled_order('o3', 'add')] });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 70, ask: 70.5 }, position, params, now,
      crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('HOLD');
  });

  it('warmup по dv: dv==null (молодая пара) → HOLD, несмотря на выполненные условия входа', () => {
    // Серия ~200 баров: hv/crsi/adx_mult/live_close != null, но dv==null (нет 15 закрытых дней).
    // Просадка от high_24h ≥ hv·adx_mult и CRSI-кроссинг заданы — на старом коде (без dv-гейта)
    // это был бы OPEN_LONG; с dv-гейтом → HOLD на всём (strategy.md §1).
    const bars = candles(young_series(shallow_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 89, ask: 89.5 }, position: null, params, now,
      crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('HOLD');
    expect(d.features_snapshot.dv).toBeNull();
    // Контроль невакуумности: остальные индикаторы готовы, т.е. HOLD именно из-за dv.
    expect(d.features_snapshot.hv).not.toBeNull();
    expect(d.features_snapshot.crsi).not.toBeNull();
    expect(d.features_snapshot.adx_mult).not.toBeNull();
  });

  it('без отсчётов (crsi_samples=[]) кроссинг не срабатывает даже при просадке → HOLD', () => {
    // Та же серия и просадка, что в ADD(avg1), но без сохранённых отсчётов CRSI → crsi_min=null → нет кроссинга.
    const bars = candles(long_series(shallow_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    const position = pos({ opened_price: 100, opened_size: 1, opened_amount: 100,
      orders: [filled_order('o1', 'open')] });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 89, ask: 89.5 }, position, params, now,
      crsi_samples: [] });
    expect(d.action).toBe('HOLD');
    expect(d.features_snapshot.crsi_min).toBeNull();
  });

  // --- Механизм A: фильтр тренда на входе (entry_sma_bars) ---

  it('фильтр входа: live_close ниже SMA → OPEN_LONG подавлен → HOLD', () => {
    const bars = candles(long_series(shallow_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    // SMA200 закрытых баров ≈ 99.8 (плато ~100), live_close=89.5 < SMA → вход блокируется.
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 89, ask: 89.5 }, position: null,
      params: { ...params, entry_sma_bars: 200 }, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('HOLD');
  });

  it('фильтр входа: live_close выше SMA → вход как раньше (OPEN_LONG)', () => {
    const bars = candles(long_series(shallow_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    // SMA2 последних закрытых = (90+88)/2 = 89 < live_close 89.5 → фильтр пропускает вход.
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 89, ask: 89.5 }, position: null,
      params: { ...params, entry_sma_bars: 2 }, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('OPEN_LONG');
  });

  it('фильтр входа не влияет на усреднение открытой позиции (ADD)', () => {
    const bars = candles(long_series(shallow_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    // entry_sma_bars=200 заблокировал бы OPEN, но позиция уже есть → ADD проходит.
    const position = pos({ opened_price: 100, opened_size: 1, opened_amount: 100,
      orders: [filled_order('o1', 'open')] });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 89, ask: 89.5 }, position,
      params: { ...params, entry_sma_bars: 200 }, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('ADD');
  });

  // --- Механизм B: катастрофный стоп-лосс (stop_loss_pct) ---

  it('стоп-лосс: просадка ≥ порога → CLOSE в минус по bid (в обход проверки прибыльности)', () => {
    const bars = candles(long_series(deep_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    // live_close=70, opened_price=100 → dd=30% ≥ stop 25% → режем в минус (bid 70 < средняя 100).
    const position = pos({ opened_price: 100, opened_size: 1, opened_amount: 100,
      orders: [filled_order('o1', 'open')] });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 70, ask: 70.5 }, position,
      params: { ...params, stop_loss_pct: 25 }, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('CLOSE');
    expect(d.price).toBe(70);
  });

  it('стоп-лосс: просадка < порога → стоп не срабатывает (обычное поведение)', () => {
    const bars = candles(long_series(deep_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    // dd=30% < stop 40% → стоп молчит; без стопа сценарий даёт ADD.
    const position = pos({ opened_price: 100, opened_size: 1, opened_amount: 100,
      orders: [filled_order('o1', 'open')] });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 70, ask: 70.5 }, position,
      params: { ...params, stop_loss_pct: 40 }, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).not.toBe('CLOSE');
  });

  it('стоп-лосс не задан → мешок держим (CLOSE не выдаётся при большой просадке)', () => {
    const bars = candles(long_series(deep_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    const position = pos({ opened_price: 100, opened_size: 1, opened_amount: 100,
      orders: [filled_order('o1', 'open')] });
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 70, ask: 70.5 }, position,
      params, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).not.toBe('CLOSE');
  });

  // --- Механизм C: фильтр режима по наклону MA (entry_sma_slope_bars) ---

  it('фильтр режима: MA не растёт (плоская/падающая) → OPEN_LONG подавлен → HOLD', () => {
    // long_series плоская → MA200 не растёт. Без фильтра это OPEN_LONG (проверено выше).
    const bars = candles(long_series(shallow_dip));
    const now = bars[bars.length - 1]!.ts + 60;
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: 89, ask: 89.5 }, position: null,
      params: { ...params, entry_sma_slope_bars: 200 }, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('HOLD');
  });

  it('фильтр режима: MA растёт → вход разрешён (OPEN_LONG)', () => {
    // Растущая серия → MA200 растёт → наклонный фильтр пропускает вход.
    const bars = candles(rising_series());
    const now = bars[bars.length - 1]!.ts + 60;
    const live = bars[bars.length - 1]!.c;
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: live - 0.5, ask: live }, position: null,
      params: { ...params, entry_sma_slope_bars: 200 }, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('OPEN_LONG');
  });

  it('фильтр режима не задан → наклон не проверяется (падающая серия всё равно даёт вход)', () => {
    // falling_series: MA падает; без фильтра режима вход должен пройти (контроль невакуумности).
    const bars = candles(falling_series());
    const now = bars[bars.length - 1]!.ts + 60;
    const live = bars[bars.length - 1]!.c;
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: live - 0.5, ask: live }, position: null,
      params, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('OPEN_LONG');
  });

  it('фильтр режима: падающая серия → OPEN_LONG подавлен → HOLD', () => {
    const bars = candles(falling_series());
    const now = bars[bars.length - 1]!.ts + 60;
    const live = bars[bars.length - 1]!.c;
    const d = no_stop_dca.decide({ candles: bars, quote: { bid: live - 0.5, ask: live }, position: null,
      params: { ...params, entry_sma_slope_bars: 200 }, now, crsi_samples: [{ ts: now - 3600, crsi: 5 }] });
    expect(d.action).toBe('HOLD');
  });
});
