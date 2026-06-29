// Чистые функции индикаторов над массивом баров (по возрастанию ts): {ts,o,h,l,c,v}.
// Все функции возвращают null, когда данных недостаточно.

import type { Candle } from './types.js';

export function sma(bars: Candle[], n: number): number | null {
  if (!bars || bars.length < n) return null;
  return bars.slice(-n).reduce((a, b) => a + b.c, 0) / n;
}

// SMA(n), сдвинутый назад на `lag` баров (для оценки наклона).
export function sma_prev(bars: Candle[], n: number, lag: number): number | null {
  if (!bars || bars.length < n + lag) return null;
  return sma(bars.slice(0, bars.length - lag), n);
}

// Максимальный high за последние n баров.
export function hh(bars: Candle[], n: number): number | null {
  if (!bars || bars.length < n) return null;
  return Math.max(...bars.slice(-n).map((b) => b.h));
}

// Минимальный low за последние n баров.
export function ll(bars: Candle[], n: number): number | null {
  if (!bars || bars.length < n) return null;
  return Math.min(...bars.slice(-n).map((b) => b.l));
}

// Wilder RSI(n) над произвольным числовым массивом значений. null, когда данных недостаточно.
export function rsi_values(values: number[], n = 14): number | null {
  if (!values || values.length < n + 1) return null;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = values[i]! - values[i - 1]!;
    if (d >= 0) gain += d; else loss -= d;
  }
  let avg_gain = gain / n, avg_loss = loss / n;
  for (let i = n + 1; i < values.length; i++) {
    const d = values[i]! - values[i - 1]!;
    avg_gain = (avg_gain * (n - 1) + (d > 0 ? d : 0)) / n;
    avg_loss = (avg_loss * (n - 1) + (d < 0 ? -d : 0)) / n;
  }
  if (avg_loss === 0) return 100;
  const rs = avg_gain / avg_loss;
  return 100 - 100 / (1 + rs);
}

// Серия знаковых серий Коннорса по ценам закрытия: +k — k-й подряд растущий бар,
// -k — падающий, 0 — без изменения. streak[0]=0.
export function streak_series(closes: number[]): number[] {
  const out: number[] = [0];
  for (let i = 1; i < closes.length; i++) {
    const prev = out[i - 1]!;
    if (closes[i]! > closes[i - 1]!) out.push(prev > 0 ? prev + 1 : 1);
    else if (closes[i]! < closes[i - 1]!) out.push(prev < 0 ? prev - 1 : -1);
    else out.push(0);
  }
  return out;
}

// Connors PercentRank: доля предыдущих `lookback` значений, СТРОГО меньших последнего, в %.
export function percent_rank(values: number[], lookback: number): number | null {
  if (!values || values.length < lookback + 1) return null;
  const cur = values[values.length - 1]!;
  const window = values.slice(values.length - 1 - lookback, values.length - 1);
  const less = window.filter((v) => v < cur).length;
  return (less / lookback) * 100;
}

export interface CrsiPeriods {
  rsi_period?: number;
  streak_period?: number;
  rank_period?: number;
}

// Connors RSI = ( RSI(close,Prsi) + RSI(streak,Pstreak) + PercentRank(ROC1,Prank) ) / 3.
// closes — цены закрытия (по возрастанию). null, когда данных недостаточно (нужно ≥ rank_period+2 закрытий).
export function connors_rsi(closes: number[], p: CrsiPeriods = {}): number | null {
  const { rsi_period = 3, streak_period = 2, rank_period = 100 } = p;
  if (!closes || closes.length < Math.max(rsi_period + 1, streak_period + 1, rank_period + 2)) return null;
  const price_rsi = rsi_values(closes, rsi_period);
  const streak_rsi = rsi_values(streak_series(closes), streak_period);
  const roc: number[] = [];
  for (let i = 1; i < closes.length; i++) roc.push((closes[i]! - closes[i - 1]!) / closes[i - 1]! * 100);
  const rank = percent_rank(roc, rank_period);
  if (price_rsi == null || streak_rsi == null || rank == null) return null;
  return (price_rsi + streak_rsi + rank) / 3;
}

export interface AtrResult { atr_abs: number; atr_pct: number; last_close: number }

// Wilder ATR(n): возвращает { atr_abs, atr_pct, last_close } или null.
export function wilder_atr(bars: Candle[], n = 14): AtrResult | null {
  if (!bars || bars.length < n + 1) return null;
  const tr: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const { h, l } = bars[i]!;
    const pc = bars[i - 1]!.c;
    tr.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  let atr = tr.slice(0, n).reduce((a, b) => a + b, 0) / n;
  for (let i = n; i < tr.length; i++) atr = (atr * (n - 1) + tr[i]!) / n;
  const last_close = bars[bars.length - 1]!.c;
  return { atr_abs: atr, atr_pct: (atr / last_close) * 100, last_close };
}

// Wilder ADX(n). Возвращает последнее значение ADX или null, когда данных недостаточно.
// Для стабильного значения нужно >= 2n+1 баров.
export function adx(bars: Candle[], n = 14): number | null {
  if (!bars || bars.length < 2 * n + 1) return null;
  const plus_dm: number[] = [], minus_dm: number[] = [], tr: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const up = bars[i]!.h - bars[i - 1]!.h;
    const down = bars[i - 1]!.l - bars[i]!.l;
    plus_dm.push(up > down && up > 0 ? up : 0);
    minus_dm.push(down > up && down > 0 ? down : 0);
    const pc = bars[i - 1]!.c;
    tr.push(Math.max(bars[i]!.h - bars[i]!.l, Math.abs(bars[i]!.h - pc), Math.abs(bars[i]!.l - pc)));
  }
  // Сглаживание Уайлдера: сначала сумма по n, затем s = s - s/n + x.
  const smooth = (arr: number[]): number[] => {
    let s = arr.slice(0, n).reduce((a, b) => a + b, 0);
    const out = [s];
    for (let i = n; i < arr.length; i++) { s = s - s / n + arr[i]!; out.push(s); }
    return out;
  };
  const tr_s = smooth(tr), p_s = smooth(plus_dm), m_s = smooth(minus_dm);
  const dx: number[] = [];
  for (let i = 0; i < tr_s.length; i++) {
    const plus_di = tr_s[i] === 0 ? 0 : 100 * (p_s[i]! / tr_s[i]!);
    const minus_di = tr_s[i] === 0 ? 0 : 100 * (m_s[i]! / tr_s[i]!);
    const denom = plus_di + minus_di;
    dx.push(denom === 0 ? 0 : 100 * Math.abs(plus_di - minus_di) / denom);
  }
  if (dx.length < n) return null;
  // ADX = сглаженный по Уайлдеру DX.
  let adx_val = dx.slice(0, n).reduce((a, b) => a + b, 0) / n;
  for (let i = n; i < dx.length; i++) adx_val = (adx_val * (n - 1) + dx[i]!) / n;
  return adx_val;
}

export interface AdxMultParams { threshold?: number; lo?: number; hi?: number }

// Множитель ADX: lo до порога включительно, hi выше него. null, когда adx неизвестен.
export function adx_mult(adx_value: number | null, p: AdxMultParams = {}): number | null {
  const { threshold = 30, lo = 1, hi = 1.3 } = p;
  if (adx_value == null || !Number.isFinite(adx_value)) return null;
  return adx_value > threshold ? hi : lo;
}
