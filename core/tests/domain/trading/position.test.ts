import { describe, it, expect } from 'vitest';
import { adds_count, recompute_aggregates, apply_fill, can_close_profitably } from '../../../domain/trading/position.js';
import type { DomainPosition, DomainOrder } from '../../../domain/trading/types.js';

function order(o: Partial<DomainOrder>): DomainOrder {
  return {
    id: 'o1', action: 'open', status: 'filled',
    requested_size: null, requested_amount: null, requested_price: null,
    filled_size: 1, filled_amount: 100, filled_price: 100, ts: 0, ...o,
  };
}

function position(orders: DomainOrder[]): DomainPosition {
  return {
    pair: 'TEST/USDT', side: 'LONG', status: 'active', orders,
    opened_size: 0, opened_amount: 0, opened_price: null,
    closed_size: null, closed_amount: null, closed_price: null,
    realized_pnl_usd: null, realized_pnl_pct: null, error: false,
  };
}

describe('position', () => {
  it('adds_count = filled open+add минус 1', () => {
    expect(adds_count([order({ action: 'open' })])).toBe(0);
    expect(adds_count([order({ action: 'open' }), order({ id: 'o2', action: 'add' })])).toBe(1);
  });

  it('recompute_aggregates считает среднюю цену входа', () => {
    const p = recompute_aggregates(position([
      order({ id: 'o1', action: 'open', filled_size: 1, filled_amount: 100 }),
      order({ id: 'o2', action: 'add', filled_size: 1, filled_amount: 80 }),
    ]));
    expect(p.opened_size).toBe(2);
    expect(p.opened_amount).toBe(180);
    expect(p.opened_price).toBe(90);
  });

  it('recompute_aggregates: при close считает realized PnL по cost-basis и закрывает позицию', () => {
    const p = recompute_aggregates(position([
      order({ id: 'o1', action: 'open', filled_size: 1, filled_amount: 100 }),
      order({ id: 'o2', action: 'close', filled_size: 1, filled_amount: 120 }),
    ]));
    expect(p.realized_pnl_usd).toBe(20);
    expect(p.realized_pnl_pct).toBe(20);
    expect(p.status).toBe('completed');
  });

  it('recompute_aggregates: только filled close (без входов) → completed, realized null', () => {
    const p = recompute_aggregates(position([
      order({ id: 'o1', action: 'close', filled_size: 1, filled_amount: 120 }),
    ]));
    expect(p.status).toBe('completed');
    expect(p.realized_pnl_usd).toBe(null);
    expect(p.realized_pnl_pct).toBe(null);
  });

  it('can_close_profitably: net>0 (LONG)', () => {
    const p = recompute_aggregates(position([order({ filled_size: 1, filled_amount: 100 })]));
    expect(can_close_profitably(p, 101)).toBe(true);
    expect(can_close_profitably(p, 100)).toBe(false);
    expect(can_close_profitably(p, 99)).toBe(false);
  });

  it('apply_fill помечает ордер filled и пересчитывает', () => {
    const p0 = position([order({ id: 'o1', action: 'open', status: 'pending', filled_size: null, filled_amount: null, filled_price: null })]);
    const p1 = apply_fill(p0, 'o1', { filled_size: 1, filled_amount: 100, filled_price: 100 });
    expect(p1.orders[0]!.status).toBe('filled');
    expect(p1.opened_size).toBe(1);
  });
});
