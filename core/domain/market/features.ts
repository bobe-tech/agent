// Признаки рынка для стратегии (hv/dv, CRSI, CRSI-min, ADX, множитель ADX, high_24h).
// Чистые функции над массивом баров (по возрастанию ts): {ts,o,h,l,c,v}.
// Anti-repaint: решения принимаются по последнему ЗАКРЫТОМУ бару (по UTC-времени).
import { hh, wilder_atr, adx, adx_mult, connors_rsi, type CrsiPeriods, type AdxMultParams } from './indicators.js';
import type { Candle, Features } from './types.js';

// Дневная волатильность (%) = ATR-14% на дневных барах из H1-истории. Только полностью закрытые дни.
function resample_daily(bars: Candle[], now_sec: number): Candle[] {
  const days = new Map<number, Candle>();
  for (const b of bars) {
    const d = Math.floor(b.ts / 86400);
    const x = days.get(d);
    if (!x) days.set(d, { ts: d * 86400, o: b.o, h: b.h, l: b.l, c: b.c, v: 0 });
    else { x.h = Math.max(x.h, b.h); x.l = Math.min(x.l, b.l); x.c = b.c; }
  }
  return [...days.values()].filter((x) => now_sec >= x.ts + 86400).sort((a, b) => a.ts - b.ts);
}

function daily_vol_pct(bars: Candle[], now_sec: number): number | null {
  const d = resample_daily(bars, now_sec);
  return wilder_atr(d, 14)?.atr_pct ?? null;
}

export interface ComputeFeaturesOpts {
  now_sec: number;
  period?: number;
  crsi_periods?: CrsiPeriods;
  adx_mult?: AdxMultParams;
  high_window_hours?: number;
  crsi_window_hours?: number;
}

export function compute_features(all_bars: Candle[], opts: ComputeFeaturesOpts): Features {
  const { now_sec, period = 3600, crsi_periods = {}, adx_mult: adx_mult_params = {},
    high_window_hours = 24, crsi_window_hours = 3 } = opts;
  if (!all_bars || all_bars.length === 0) throw new Error('нет свечей');
  const last_raw = all_bars[all_bars.length - 1]!;
  const last_raw_closed = now_sec >= last_raw.ts + period;
  const bars = last_raw_closed ? all_bars : all_bars.slice(0, -1);
  if (bars.length === 0) throw new Error('пока нет закрытых баров');

  const latest = bars[bars.length - 1]!;
  const atr = wilder_atr(bars, 14);
  const dv = daily_vol_pct(bars, now_sec);
  const adx_val = adx(bars, 14);

  const closed_closes = bars.map((b) => b.c);
  const crsi_series = last_raw_closed ? closed_closes : [...closed_closes, last_raw.c];
  const crsi = connors_rsi(crsi_series, crsi_periods);

  const live_close = last_raw.c;
  const high_bars = Math.max(1, Math.round((high_window_hours * 3600) / period));
  const high_24h = hh(all_bars, high_bars);

  return {
    close: latest.c,
    live_close,
    high_24h,
    hv: atr?.atr_pct ?? null,
    dv,
    adx: adx_val,
    adx_mult: adx_mult(adx_val, adx_mult_params),
    crsi,
    // crsi_min заполняется стратегией из сохранённых отсчётов (Задача 13), не пересчитывается по барам
    crsi_min: null,
    crsi_window_hours,
  };
}
