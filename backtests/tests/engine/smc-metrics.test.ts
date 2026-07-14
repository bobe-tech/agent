import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { compute_smc_summary } from '../../engine/smc-metrics.js';
import type { Trade } from '../../../core/domain/smc/strategy/types.js';

const trade = (pnl: number, r: number, entry_ts: number, closed_ts: number): Trade => ({
  side: 'SHORT', entry_ts, entry_price: Big(100), initial_stop: Big(104), tp_prices: [], exits: [],
  pnl_usd: Big(pnl), r_multiple: Big(r), closed_ts,
  setup_type: 'order_block', confirmations: ['order_block'],
});

describe('compute_smc_summary', () => {
  it('считает сводку по сделкам и просадку по кривой', () => {
    const trades = [trade(100, 1, 0, 1800), trade(-50, -1, 3600, 5400)];
    const eq = [
      { ts: 0, equity: Big(10000) },
      { ts: 900, equity: Big(10100) },
      { ts: 1800, equity: Big(9900) },
    ];
    const s = compute_smc_summary(trades, eq, Big(10000));
    expect(s.trades_total).toBe(2);
    expect(s.wins).toBe(1);
    expect(s.win_rate_pct.eq(50)).toBe(true);
    expect(s.pnl_usd.eq(50)).toBe(true);
    expect(s.pnl_pct.toNumber()).toBeCloseTo(0.5);
    expect(s.avg_r.eq(0)).toBe(true);
    expect(s.max_drawdown_pct.toNumber()).toBeCloseTo((10100 - 9900) / 10100 * 100); // ≈1.98
  });

  it('пустой набор сделок → нули без деления на ноль', () => {
    const s = compute_smc_summary([], [{ ts: 0, equity: Big(10000) }], Big(10000));
    expect(s.trades_total).toBe(0);
    expect(s.win_rate_pct.eq(0)).toBe(true);
    expect(s.avg_r.eq(0)).toBe(true);
  });
});
