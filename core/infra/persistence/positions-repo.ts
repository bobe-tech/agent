// Postgres-адаптер позиций/ордеров (порт mcp/account.js: openPosition/addToPosition/
// closePosition/recomputePosition без блокчейна/twak — фактические суммы приходят из Fill).
// Маппинг DomainPosition ↔ таблицы positions/orders. Деньги/агрегаты считаются в SQL (recompute).
import { query, transaction } from './db.js';
import type { DomainPosition, DomainOrder } from '../../domain/trading/types.js';

type Row = Record<string, unknown>;

// numeric из pg приходит строкой. Утилиты приведения.
function to_num(v: unknown): number {
  return Number(v);
}
function to_num_or_null(v: unknown): number | null {
  return v == null ? null : Number(v);
}

// status БД (active/completed/cancelled) → доменный статус ордера (pending/filled/cancelled).
function order_status_from_db(status: string): DomainOrder['status'] {
  if (status === 'completed') return 'filled';
  if (status === 'cancelled') return 'cancelled';
  return 'pending';
}

// status доменного ордера → status БД.
function order_status_to_db(status: DomainOrder['status']): string {
  if (status === 'filled') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  return 'active';
}

function map_order_row(r: Row): DomainOrder {
  const status = order_status_from_db(String(r['status']));
  const completed = status === 'filled';
  return {
    id: String(r['id']),
    action: String(r['action']) as DomainOrder['action'],
    status,
    requested_size: to_num_or_null(r['requested_size']),
    requested_amount: to_num_or_null(r['requested_amount']),
    requested_price: to_num_or_null(r['requested_price']),
    filled_size: completed ? to_num_or_null(r['filled_size']) : null,
    filled_amount: completed ? to_num_or_null(r['filled_amount']) : null,
    filled_price: completed ? to_num_or_null(r['filled_price']) : null,
    ts: Math.floor(new Date(String(r['created_at'])).getTime() / 1000),
  };
}

function map_position_row(row: Row, orders: DomainOrder[]): DomainPosition {
  return {
    id: String(row['id']),
    pair: String(row['pair']),
    side: String(row['side']) as DomainPosition['side'],
    status: String(row['status']) as DomainPosition['status'],
    orders,
    opened_size: to_num(row['opened_size']),
    opened_amount: to_num(row['opened_amount']),
    opened_price: to_num_or_null(row['opened_price']),
    closed_size: to_num_or_null(row['closed_size']),
    closed_amount: to_num_or_null(row['closed_amount']),
    closed_price: to_num_or_null(row['closed_price']),
    realized_pnl_usd: to_num_or_null(row['realized_pnl_usd']),
    realized_pnl_pct: to_num_or_null(row['realized_pnl_pct']),
    error: Boolean(row['error']),
  };
}

// Активная версия параметров пары (FK positions.params_version → params.version).
async function active_params_version(pair: string): Promise<number> {
  const { rows } = await query<{ version: number }>(
    `SELECT version FROM params WHERE pair=$1 AND is_active LIMIT 1`, [pair]);
  const v = rows[0]?.version;
  if (v == null) throw new Error(`нет активной версии параметров для пары ${pair}`);
  return v;
}

// Загрузка позиции по id вместе с ордерами (порядок ордеров — по id, паритет с getState).
async function load_by_id(id: string): Promise<DomainPosition | null> {
  const { rows } = await query<Row>(`SELECT * FROM positions WHERE id=$1`, [id]);
  const prow = rows[0];
  if (!prow) return null;
  const { rows: orows } = await query<Row>(
    `SELECT * FROM orders WHERE position_id=$1 ORDER BY id`, [id]);
  return map_position_row(prow, orows.map(map_order_row));
}

// load_position: активная позиция пары (одна активная LONG на пару) или null.
export async function load_position(pair: string): Promise<DomainPosition | null> {
  const { rows } = await query<Row>(
    `SELECT * FROM positions WHERE pair=$1 AND status='active' ORDER BY id DESC LIMIT 1`, [pair]);
  const prow = rows[0];
  if (!prow) return null;
  const { rows: orows } = await query<Row>(
    `SELECT * FROM orders WHERE position_id=$1 ORDER BY id`, [String(prow['id'])]);
  return map_position_row(prow, orows.map(map_order_row));
}

// save_position: маппит DomainPosition в positions/orders.
// - Новая позиция (без id) → INSERT positions (агрегаты 0, NULL для реликтовых колонок эпохи ИИ),
//   затем INSERT всех ордеров.
// - Существующая (есть id) → INSERT только НОВЫХ ордеров (которых ещё нет в БД).
// Агрегаты opened_*/closed_* пересчитываются в SQL из completed-ордеров (порт recomputePosition).
// realized_pnl и статус completed выставляются по образцу closePosition (cost-basis на проданной доле).
// Возвращает DomainPosition с реальным id из таблицы positions (Important Задачи 7).
export async function save_position(position: DomainPosition): Promise<DomainPosition> {
  return transaction(async () => {
    const params_version = await active_params_version(position.pair);
    let position_id = position.id ?? null;
    let existing_ids = new Set<string>();

    if (position_id == null) {
      const { rows } = await query<{ id: string }>(
        `INSERT INTO positions
           (pair, side, status, opened_size, opened_amount, opened_price,
            regime_at_entry, features_at_entry, expected_move_pct, params_version, error)
         VALUES ($1,$2,$3,0,0,NULL,NULL,NULL,NULL,$4,$5) RETURNING id`,
        [position.pair, position.side, 'active', params_version, position.error]);
      position_id = String(rows[0]!.id);
    } else {
      const { rows } = await query<{ id: string }>(
        `SELECT id FROM orders WHERE position_id=$1`, [position_id]);
      existing_ids = new Set(rows.map((r) => String(r.id)));
    }

    // INSERT новых ордеров (доменные id, отсутствующие в БД).
    for (const o of position.orders) {
      if (existing_ids.has(o.id)) continue;
      const db_status = order_status_to_db(o.status);
      const filled = o.status === 'filled';
      await query(
        `INSERT INTO orders
           (position_id, pair, side, action, status, status_at,
            requested_size, requested_amount, requested_price, filled_size, filled_amount, filled_price, params_version)
         VALUES ($1,$2,$3,$4,$5,now(),$6,$7,$8,$9,$10,$11,$12)`,
        [position_id, position.pair, position.side, o.action, db_status,
         o.requested_size, o.requested_amount, o.requested_price,
         filled ? o.filled_size ?? 0 : 0,
         filled ? o.filled_amount ?? 0 : 0,
         filled ? o.filled_price : null,
         params_version]);
    }

    // Пересчёт агрегатов из completed-ордеров (порт recomputePosition из account.js).
    await query(
      `WITH agg AS (
         SELECT
           coalesce(sum(filled_size)   FILTER (WHERE action IN ('open','add')),0) AS o_size,
           coalesce(sum(filled_amount) FILTER (WHERE action IN ('open','add')),0) AS o_amount,
           coalesce(sum(filled_size)   FILTER (WHERE action='close'),0)           AS c_size,
           coalesce(sum(filled_amount) FILTER (WHERE action='close'),0)           AS c_amount
         FROM orders WHERE position_id=$1 AND status='completed')
       UPDATE positions p SET
         opened_size   = agg.o_size,
         opened_amount = agg.o_amount,
         opened_price  = CASE WHEN agg.o_size>0 THEN agg.o_amount/agg.o_size ELSE NULL END,
         closed_size   = CASE WHEN agg.c_size>0 THEN agg.c_size ELSE NULL END,
         closed_amount = CASE WHEN agg.c_size>0 THEN agg.c_amount ELSE NULL END,
         closed_price  = CASE WHEN agg.c_size>0 THEN agg.c_amount/agg.c_size ELSE NULL END
       FROM agg WHERE p.id=$1`,
      [position_id]);

    // Статус позиции: completed (с realized PnL по cost-basis проданной доли) либо текущий доменный.
    if (position.status === 'completed') {
      await query(
        `UPDATE positions SET status='completed', status_at=now(),
           realized_pnl_usd = CASE
             WHEN side='LONG' AND opened_size > 0 AND opened_amount > 0 AND closed_size > 0
               THEN closed_amount - opened_amount * (closed_size / opened_size)
             ELSE NULL END,
           realized_pnl_pct = CASE
             WHEN side='LONG' AND opened_size > 0 AND opened_amount > 0 AND closed_size > 0
               THEN (closed_amount - opened_amount * (closed_size / opened_size))
                    / (opened_amount * (closed_size / opened_size)) * 100
             ELSE NULL END
         WHERE id=$1`,
        [position_id]);
    } else if (position.status === 'cancelled') {
      await query(`UPDATE positions SET status='cancelled', status_at=now() WHERE id=$1`, [position_id]);
    }

    const saved = await load_by_id(position_id);
    if (!saved) throw new Error(`позиция #${position_id} не найдена после сохранения`);
    return saved;
  });
}
