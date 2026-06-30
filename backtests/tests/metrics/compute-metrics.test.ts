import { describe, it, expect } from 'vitest';
import { compute_metrics } from '../../metrics/compute-metrics.js';
import { MemoryStore } from '../../adapters/memory-store.js';
import type { BacktestInput, TickPoint } from '../../engine/types.js';
import type { DomainPosition } from '../../../core/domain/trading/types.js';
import type { NoStopDcaParams } from '../../../core/domain/strategy/no-stop-dca.js';

const PARAMS = {} as NoStopDcaParams;
const input: BacktestInput = {
  pair: 'ETH/USDT', candles: [], params: PARAMS, start_balance_usd: 1000,
  spread_bps: 0, fee_bps: 0, slippage_bps: 0, csv_name: 'x', csv_sha256: 'y',
};

const tick = (ts: number, equity: number, in_market = false, cap = 0): TickPoint => ({
  ts, action: 'HOLD', equity_usd: equity, mark: 1, in_market, capital_used_usd: cap,
  crsi: null, hv: null, dv: null, adx_mult: null, live_close: null, high_24h: null,
});

const won_position = (): DomainPosition => ({
  id: 'p1', pair: 'ETH/USDT', side: 'LONG', status: 'completed',
  orders: [
    { id: 'o1', action: 'open', status: 'filled', requested_size: null, requested_amount: 100, requested_price: 2000, filled_size: 0.05, filled_amount: 100, filled_price: 2000, ts: 3600 },
    { id: 'o2', action: 'close', status: 'filled', requested_size: 0.05, requested_amount: null, requested_price: 2200, filled_size: 0.05, filled_amount: 110, filled_price: 2200, ts: 3600 + 2 * 3600 },
  ],
  opened_size: 0.05, opened_amount: 100, opened_price: 2000,
  closed_size: 0.05, closed_amount: 110, closed_price: 2200,
  realized_pnl_usd: 10, realized_pnl_pct: 10, error: false,
});

describe('compute_metrics', () => {
  it('считает PnL, drawdown, winrate, время удержания', () => {
    const store = new MemoryStore();
    store.save_position(won_position());
    // кривая equity: 1000 → 1050 (пик) → 1020 (просадка) → 1110 (финал)
    [tick(0, 1000), tick(1, 1050, true, 100), tick(2, 1020, true, 100), tick(3, 1110)].forEach((t) => store.record_tick(t));

    const m = compute_metrics(store, input);
    expect(m.pnl_usd).toBeCloseTo(110);          // 1110 - 1000
    expect(m.pnl_pct).toBeCloseTo(11);
    expect(m.trades_total).toBe(1);
    expect(m.trades_won).toBe(1);
    expect(m.win_rate_pct).toBeCloseTo(100);
    expect(m.worst_trade_pnl_usd).toBeCloseTo(10);
    expect(m.avg_adds).toBeCloseTo(0);            // только open+close
    expect(m.max_drawdown_usd).toBeCloseTo(30);   // 1050 → 1020
    expect(m.max_drawdown_pct).toBeCloseTo(30 / 1050 * 100);
    expect(m.max_hold_hours).toBeCloseTo(2);      // (close.ts - open.ts)/3600
    expect(m.time_in_market_pct).toBeCloseTo(50); // 2 из 4 тиков
    expect(m.max_capital_used_usd).toBeCloseTo(100);
  });

  it('пустой прогон без сделок → нулевые агрегаты, equity = старт', () => {
    const store = new MemoryStore();
    [tick(0, 1000), tick(1, 1000)].forEach((t) => store.record_tick(t));
    const m = compute_metrics(store, input);
    expect(m.pnl_usd).toBeCloseTo(0);
    expect(m.trades_total).toBe(0);
    expect(m.win_rate_pct).toBe(0);
    expect(m.max_drawdown_pct).toBe(0);
    expect(m.apr_pct).toBe(0); // candles пустые → span_days=0 → APR=0 (без деления на ноль)
  });

  it('считает APR = (pnl_pct / дней активного периода) * 365 — по ts тиков, не по CSV', () => {
    const store = new MemoryStore();
    // активный период 10 суток: первый тик ts=0 (equity 1000), последний ts=10*86400 (equity 1100) → pnl_pct=10%
    store.record_tick(tick(0, 1000));
    store.record_tick(tick(10 * 86400, 1100));
    const m = compute_metrics(store, input);
    expect(m.pnl_pct).toBeCloseTo(10);
    expect(m.apr_pct).toBeCloseTo((10 / 10) * 365); // 10% за 10 дней → 365% годовых
  });
});
