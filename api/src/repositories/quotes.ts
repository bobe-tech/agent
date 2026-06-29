import { query } from '../../../core/db.js';

export interface Quote {
  bid: number;
  ask: number;
  mid: number;
  ts: number;
}

// Источник twak удалён, поэтому отдельной таблицы котировок больше нет: при paper-trading
// «живая цена» = последний close часовой свечи (таблица candles, tf='1h'). bid=ask=mid=close,
// ts = время свечи. Сигнатуры функций сохранены — меняется только источник данных.

// Последняя цена по одной паре: close свежайшей часовой свечи. close — NUMERIC, проецируем в float8
// (число); ts — BIGINT (pg отдаёт строкой, приводим Number()). null, если свечей нет.
export async function getLatestQuote(pair: string): Promise<Quote | null> {
  const { rows } = await query<{ close: number; ts: string }>(
    `SELECT close::float8 AS close, ts
       FROM candles WHERE pair = $1 AND tf = '1h' ORDER BY ts DESC LIMIT 1`,
    [pair],
  );
  const r = rows[0];
  if (!r) return null;
  return { bid: r.close, ask: r.close, mid: r.close, ts: Number(r.ts) };
}

// Последняя цена по списку пар одним запросом (для нереализованного PnL): close свежайшей часовой
// свечи каждой пары. bid=ask=close. Пары без свечей отсутствуют в карте.
export async function getLatestQuotes(pairs: string[]): Promise<Record<string, { bid: number; ask: number }>> {
  if (pairs.length === 0) return {};
  const { rows } = await query<{ pair: string; close: number }>(
    `SELECT DISTINCT ON (pair) pair, close::float8 AS close
       FROM candles WHERE pair = ANY($1) AND tf = '1h' ORDER BY pair, ts DESC`,
    [pairs],
  );
  const out: Record<string, { bid: number; ask: number }> = {};
  for (const r of rows) out[r.pair] = { bid: r.close, ask: r.close };
  return out;
}
