// Порт `recomputePosition` + блока realized-PnL из `mcp/account.js` как чистые
// in-memory функции на big.js (без SQL/блокчейна).
import Big from 'big.js';
import type { DomainOrder, DomainPosition, Fill } from './types.js';

// Количество докупок: filled open+add минус первый вход (open).
export function adds_count(orders: DomainOrder[]): number {
  const legs = orders.filter((o) => (o.action === 'open' || o.action === 'add') && o.status === 'filled').length;
  return legs - 1;
}

// Время (ts) первого filled-ордера заданного действия в позиции (или null, если такого нет).
// Используется бэктестом для времени открытия/закрытия позиции (engine метрики и запись в БД).
export function order_ts(orders: DomainOrder[], action: DomainOrder['action']): number | null {
  const o = orders.find((x) => x.action === action && x.status === 'filled');
  return o ? o.ts : null;
}

// Пересчёт opened_*/closed_*/realized_pnl из filled-ордеров.
export function recompute_aggregates(position: DomainPosition): DomainPosition {
  const filled = position.orders.filter((o) => o.status === 'filled');
  let o_size = Big(0), o_amount = Big(0), c_size = Big(0), c_amount = Big(0);
  for (const o of filled) {
    if (o.action === 'open' || o.action === 'add') {
      o_size = o_size.plus(o.filled_size ?? 0);
      o_amount = o_amount.plus(o.filled_amount ?? 0);
    } else if (o.action === 'close') {
      c_size = c_size.plus(o.filled_size ?? 0);
      c_amount = c_amount.plus(o.filled_amount ?? 0);
    }
  }
  const opened_size = o_size.toNumber();
  const opened_amount = o_amount.toNumber();
  const opened_price = o_size.gt(0) ? o_amount.div(o_size).toNumber() : null;
  const has_close = c_size.gt(0);
  const closed_size = has_close ? c_size.toNumber() : null;
  const closed_amount = has_close ? c_amount.toNumber() : null;
  const closed_price = has_close ? c_amount.div(c_size).toNumber() : null;

  // Статус: позиция переходит в 'completed' ВСЕГДА при наличии исполненного
  // close-ордера, независимо от наличия входов (паритет с mcp/account.js).
  const status = has_close ? 'completed' : position.status;

  // Realized PnL считаем отдельно: только если есть и входы, и выходы.
  // В вырожденном случае (close без входов) realized остаётся null.
  let realized_pnl_usd: number | null = null;
  let realized_pnl_pct: number | null = null;
  if (has_close && o_size.gt(0) && o_amount.gt(0)) {
    const cost_sold = o_amount.times(c_size.div(o_size));   // cost-basis проданной доли
    const realized = c_amount.minus(cost_sold);
    realized_pnl_usd = realized.toNumber();
    realized_pnl_pct = cost_sold.gt(0) ? realized.div(cost_sold).times(100).toNumber() : null;
  }

  return { ...position, opened_size, opened_amount, opened_price,
    closed_size, closed_amount, closed_price, realized_pnl_usd, realized_pnl_pct, status };
}

// Помечает ордер filled с фактическими суммами и пересчитывает агрегаты.
export function apply_fill(position: DomainPosition, order_id: string, fill: Fill): DomainPosition {
  const orders = position.orders.map((o) => o.id === order_id
    ? { ...o, status: 'filled' as const, filled_size: fill.filled_size, filled_amount: fill.filled_amount, filled_price: fill.filled_price }
    : o);
  return recompute_aggregates({ ...position, orders });
}

// Инвариант net>0 для LONG: price*opened_size - opened_amount > 0.
export function can_close_profitably(position: DomainPosition, price: number): boolean {
  if (position.side !== 'LONG' || position.opened_size <= 0) return false;
  return Big(price).times(position.opened_size).minus(position.opened_amount).gt(0);
}
