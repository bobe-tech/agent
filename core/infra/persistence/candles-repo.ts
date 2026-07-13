// Чтение свечей из БД (порт readCandles из core/candles-store.js → доменный Candle[]).
import { query } from '../../db.js';
import type { Candle } from '../../domain/market/types.js';

interface CandleRow {
  ts: string | number;
  open: string | number;
  high: string | number;
  low: string | number;
  close: string | number;
  volume: string | number | null;
}

// Последние `limit` баров пары/таймфрейма в порядке возрастания ts.
// NUMERIC из pg приходит строкой → Number(). volume может быть null → 0 (доменный Candle.v: number).
export async function read_candles(pair: string, tf: string, limit: number): Promise<Candle[]> {
  const { rows } = await query<CandleRow>(
    `SELECT ts, open, high, low, close, volume
       FROM candles WHERE pair = $1 AND tf = $2 ORDER BY ts DESC LIMIT $3`,
    [pair, tf, limit],
  );
  return rows
    .map((r) => ({
      ts: Number(r.ts),
      o: Number(r.open),
      h: Number(r.high),
      l: Number(r.low),
      c: Number(r.close),
      v: r.volume == null ? 0 : Number(r.volume),
    }))
    .reverse();
}

// Массовый upsert свечей одной пары/таймфрейма (порт upsertCandles из core/candles-store.js).
// bars — доменные Candle[] {ts,o,h,l,c,v} по возрастанию. Возвращает число затронутых строк.
// Дедуп по ts: источник может вернуть два бара с одним временем открытия (одиночный INSERT ... ON CONFLICT
// не может дважды задеть одну строку — схлопываем дубликаты, последний бар для ts побеждает).
export async function upsert_candles(pair: string, tf: string, bars: Candle[]): Promise<number> {
  if (!bars || bars.length === 0) return 0;
  const by_ts = new Map<number, Candle>();
  for (const b of bars) by_ts.set(b.ts, b);
  const unique = [...by_ts.values()];
  const placeholders: string[] = [];
  const params: unknown[] = [];
  let i = 1;
  for (const b of unique) {
    placeholders.push(`($${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++})`);
    params.push(pair, tf, b.ts, b.o, b.h, b.l, b.c, b.v ?? null);
  }
  const sql = `
    INSERT INTO candles (pair, tf, ts, open, high, low, close, volume)
    VALUES ${placeholders.join(',')}
    ON CONFLICT (pair, tf, ts) DO UPDATE SET
      open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low,
      close = EXCLUDED.close, volume = EXCLUDED.volume, updated_at = now()`;
  const res = await query(sql, params);
  return res.rowCount ?? unique.length;
}

// Удаление свечей таймфрейма старше N дней (ограничение размера таблицы; порт pruneOldCandles).
export async function prune_old_candles(tf: string, days: number): Promise<number> {
  const cutoff = Math.floor(Date.now() / 1000) - days * 86400;
  const res = await query('DELETE FROM candles WHERE tf = $1 AND ts < $2', [tf, cutoff]);
  return res.rowCount ?? 0;
}
