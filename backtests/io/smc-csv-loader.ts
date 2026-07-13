import Big from 'big.js';
import type { SmcCandle } from '../../core/domain/smc/market/types.js';

const MINUTE = 60;

// open_time Binance: спот в мс, фьючерс в с. Нормализуем: > 10^12 → мс.
function to_seconds(open_time: number): number {
  return open_time > 1e12 ? Math.floor(open_time / 1000) : open_time;
}

export interface LoadSmcCsvOpts { from?: number; to?: number; }
export interface LoadSmcCsvResult { candles: SmcCandle[]; gaps: number; }

// Парсит CSV Binance klines в SmcCandle[] с ТОЧНЫМИ значениями Big (из строк колонок, без float).
// Колонки: open_time, open, high, low, close, volume. Заголовок/мусор пропускается. Дедуп по ts, сортировка.
export function load_smc_candles(text: string, opts: LoadSmcCsvOpts = {}): LoadSmcCsvResult {
  const by_ts = new Map<number, SmcCandle>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    const cols = line.split(',');
    const open_time = Number(cols[0]);
    if (!Number.isFinite(open_time)) continue;
    const ts = to_seconds(open_time);
    if (opts.from != null && ts < opts.from) continue;
    if (opts.to != null && ts > opts.to) continue;
    try {
      const o = Big(cols[1] ?? '');
      const h = Big(cols[2] ?? '');
      const l = Big(cols[3] ?? '');
      const c = Big(cols[4] ?? '');
      const v = Big(cols[5] ?? '0');
      by_ts.set(ts, { ts, o, h, l, c, v });
    } catch {
      continue; // нечисловая строка (заголовок/мусор)
    }
  }
  const candles = [...by_ts.values()].sort((a, b) => a.ts - b.ts);
  let gaps = 0;
  for (let i = 1; i < candles.length; i++) {
    const step = (candles[i]!.ts - candles[i - 1]!.ts) / MINUTE;
    if (step > 1) gaps += step - 1;
  }
  return { candles, gaps };
}
