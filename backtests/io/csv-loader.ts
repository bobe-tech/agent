import type { Candle } from '../../core/domain/market/types.js';

const MINUTE = 60;

export interface LoadCsvOpts {
  from?: number; // Unix-секунды включительно
  to?: number;
}

export interface LoadCsvResult {
  candles: Candle[];
  gaps: number; // суммарно пропущенных минутных баров между соседними свечами
}

// open_time Binance: спотовые klines — в миллисекундах. Нормализуем по величине (> 10^12 → мс).
function to_seconds(open_time: number): number {
  return open_time > 1e12 ? Math.floor(open_time / 1000) : open_time;
}

// Парсит CSV-текст Binance klines в Candle[]. Колонки: open_time, open, high, low, close, volume, ...
// Заголовок (нечисловой open_time) пропускается. Дедуп по ts, сортировка по возрастанию.
export function load_candles_csv(text: string, opts: LoadCsvOpts = {}): LoadCsvResult {
  const by_ts = new Map<number, Candle>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    const cols = line.split(',');
    const open_time = Number(cols[0]);
    if (!Number.isFinite(open_time)) continue; // заголовок/мусор
    const ts = to_seconds(open_time);
    const o = Number(cols[1]);
    const h = Number(cols[2]);
    const l = Number(cols[3]);
    const c = Number(cols[4]);
    const v = Number(cols[5] ?? 0);
    if (![o, h, l, c].every(Number.isFinite)) continue;
    if (opts.from != null && ts < opts.from) continue;
    if (opts.to != null && ts > opts.to) continue;
    by_ts.set(ts, { ts, o, h, l, c, v: Number.isFinite(v) ? v : 0 });
  }
  const candles = [...by_ts.values()].sort((a, b) => a.ts - b.ts);

  let gaps = 0;
  for (let i = 1; i < candles.length; i++) {
    const step = (candles[i]!.ts - candles[i - 1]!.ts) / MINUTE;
    if (step > 1) gaps += step - 1;
  }
  return { candles, gaps };
}
