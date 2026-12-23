import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { run_smc_backtest } from '../../engine/run-smc-backtest.js';
import type { SmcBacktestInput } from '../../engine/run-smc-backtest.js';
import type { SmcCandle } from '../../../core/domain/smc/market/types.js';

const base: Omit<SmcBacktestInput, 'candles'> = {
  start_cash: Big(10000), fee_bps: 0, slippage_bps: 0, spread_bps: 0,
  strategy: {
    risk_pct: Big('0.01'), return_window_hours: 24, stop_buffer_pct: Big('0.001'),
    tp_r_multiples: [Big(1), Big(2), Big(3)],
    tp_fractions: [Big(1).div(3), Big(1).div(3), Big(1).div(3)],
    require_htf_trend_alignment: false, stop_mode: 'ob_edge', min_confirmations: 0,
  },
  structure_htf: { fractal_wing: 2, min_gap_bars: 3 },
  structure_ltf: { fractal_wing: 2, min_gap_bars: 3 },
  liquidity: { eqh_tolerance: Big('0.0015'), liquidity_lookback: 10 },
  order_block: { impulse_min_pct: Big('0.01'), impulse_max_bars: 5, ob_max_pct: Big('0.06'), ob_zone_mode: 'candle', min_swept_swing_count: 1, enabled: true },
  range: { range_tolerance: Big('0.005'), min_touches: 2, swing_lookback: 10, enabled: false },
  fvg: { enabled: true, max_leg: 3, min_gap_pct: Big('0'), overlap_max: Big('0.5'), mitigation_pct: Big('0.5') },
};

describe('run_smc_backtest', () => {
  it('на плоской цене нет свингов → нет ОБ → нет сделок, эквити = стартовой', () => {
    const candles: SmcCandle[] = [];
    for (let i = 0; i < 300; i++) candles.push({ ts: i * 60, o: Big(100), h: Big(100), l: Big(100), c: Big(100), v: Big(1) });
    const res = run_smc_backtest({ ...base, candles });
    expect(res.trades).toHaveLength(0);
    expect(res.summary.trades_total).toBe(0);
    expect(res.equity_curve.length).toBeGreaterThan(0);
    expect(res.equity_curve.every((p) => p.equity.eq(10000))).toBe(true);
  });
});
