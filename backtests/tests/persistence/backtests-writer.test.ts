import { describe, it, expect } from 'vitest';
import { createPool, withTransaction, query } from '../../../core/infra/persistence/db.js';
import { write_backtest } from '../../persistence/backtests-writer.js';
import type { BacktestResult } from '../../engine/types.js';
import type { NoStopDcaParams } from '../../../core/domain/strategy/no-stop-dca.js';

createPool({ test: true });

const PARAMS = { sizes_usd: [20, 30, 50] } as unknown as NoStopDcaParams;

const result = (): BacktestResult => ({
  run: {
    pair: 'ETH/USDT', cadence: 'minute', csv_name: 'ETHUSDT-1m.csv', csv_sha256: 'deadbeef',
    candles_count: 2, range_from: 1700000000, range_to: 1700003600,
    warmup_bars: 400, active_from: 1700000600,
    spread_bps: 10, fee_bps: 0, slippage_bps: 0, start_balance_usd: 1000, params: PARAMS, duration_ms: 42,
  },
  metrics: {
    pnl_usd: 10, pnl_pct: 1, apr_pct: 36.5, return_on_peak_pct: 10, max_drawdown_pct: 5, max_drawdown_usd: 50,
    trades_total: 1, trades_won: 1, win_rate_pct: 100, avg_trade_pnl_usd: 10, worst_trade_pnl_usd: 10,
    avg_adds: 0, avg_hold_hours: 2, max_hold_hours: 2, time_in_market_pct: 50, max_capital_used_usd: 100,
    sharpe: 1.2, sortino: 1.5,
  },
  positions: [{
    id: 'p1', pair: 'ETH/USDT', side: 'LONG', status: 'completed',
    orders: [
      { id: 'o1', action: 'open', status: 'filled', requested_size: null, requested_amount: 100, requested_price: 2000, filled_size: 0.05, filled_amount: 100, filled_price: 2000, ts: 1700000000 },
      { id: 'o2', action: 'close', status: 'filled', requested_size: 0.05, requested_amount: null, requested_price: 2200, filled_size: 0.05, filled_amount: 110, filled_price: 2200, ts: 1700003600 },
    ],
    opened_size: 0.05, opened_amount: 100, opened_price: 2000,
    closed_size: 0.05, closed_amount: 110, closed_price: 2200,
    realized_pnl_usd: 10, realized_pnl_pct: 10, error: false,
  }],
  ticks: [
    { ts: 1700000000, action: 'OPEN_LONG', equity_usd: 1000, mark: 2000, in_market: true, capital_used_usd: 100, crsi: 18, hv: 1.2, dv: 2.4, adx_mult: 1, live_close: 2000, high_24h: 2100 },
    { ts: 1700003600, action: 'CLOSE', equity_usd: 1010, mark: 2200, in_market: false, capital_used_usd: 0, crsi: 60, hv: 1.1, dv: 2.3, adx_mult: 1, live_close: 2200, high_24h: 2200 },
  ],
});

describe('write_backtest', () => {
  it('пишет 4 таблицы в одной транзакции и возвращает backtest_id', async () => {
    await withTransaction(async () => {
      const id = await write_backtest(result());
      expect(id).toBeGreaterThan(1000);

      const bt = await query<{ pnl_usd: string; trades_total: number }>('SELECT pnl_usd, trades_total FROM backtests WHERE id=$1', [id]);
      expect(Number(bt.rows[0]!.pnl_usd)).toBeCloseTo(10);
      expect(bt.rows[0]!.trades_total).toBe(1);

      const pos = await query('SELECT id FROM backtest_positions WHERE backtest_id=$1', [id]);
      expect(pos.rows).toHaveLength(1);
      const ord = await query('SELECT id FROM backtest_orders WHERE backtest_id=$1', [id]);
      expect(ord.rows).toHaveLength(2);
      const ticks = await query('SELECT id FROM backtest_ticks WHERE backtest_id=$1', [id]);
      expect(ticks.rows).toHaveLength(2);
    });
  });
});
