// Запись журнала решений в таблицу decisions (адаптер порта append_journal из Задачи 7).
import { query } from './db.js';
import type { DecisionJournalEntry } from '../../application/ports.js';
import type { CrsiSample } from '../../domain/market/types.js';

// Пишет один тик решения: действие, причина, снимок признаков, котировка, ссылка на позицию.
// entry.ts — UTC-секунды (детерминизм тика) → to_timestamp в TIMESTAMPTZ.
export async function append_journal(entry: DecisionJournalEntry): Promise<void> {
  await query(
    `INSERT INTO decisions (pair, ts, action, reason, features, bid, ask, position_id)
     VALUES ($1, to_timestamp($2), $3, $4, $5::jsonb, $6, $7, $8)`,
    [
      entry.pair,
      entry.ts,
      entry.action,
      entry.reason,
      JSON.stringify(entry.features),
      entry.bid,
      entry.ask,
      entry.position_id,
    ],
  );
}

// Сохранённые живые отсчёты CRSI за окно window_hours (как в исходной стратегии: MIN(crsi) из журнала тиков).
// Читает features->>'crsi' из таблицы decisions для пары в окне [now_sec - window_hours*3600 .. now_sec].
export async function load_crsi_samples(pair: string, window_hours: number, now_sec: number): Promise<CrsiSample[]> {
  const from = now_sec - window_hours * 3600;
  const { rows } = await query<{ ts: string; crsi: number }>(
    `SELECT extract(epoch FROM ts)::bigint AS ts, (features->>'crsi')::float8 AS crsi
       FROM decisions
      WHERE pair = $1 AND ts >= to_timestamp($2) AND ts <= to_timestamp($3) AND (features->>'crsi') IS NOT NULL
      ORDER BY ts`,
    [pair, from, now_sec],
  );
  return rows.map((r) => ({ ts: Number(r.ts), crsi: r.crsi }));
}
