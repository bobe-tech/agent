import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Big from 'big.js';
import { load_smc_candles } from '../../io/smc-csv-loader.js';
import { run_smc_backtest } from '../../engine/run-smc-backtest.js';
import type { SmcBacktestInput } from '../../engine/run-smc-backtest.js';
import { s8 } from '../../../core/domain/smc/decimal.js';

const fixture_path = fileURLToPath(new URL('../fixtures/eth-1m-slice.csv', import.meta.url));

const params: Omit<SmcBacktestInput, 'candles'> = {
  start_cash: Big(10000), fee_bps: 5, slippage_bps: 2, spread_bps: 2,
  strategy: {
    risk_pct: Big('0.01'), return_window_hours: 24, stop_buffer_pct: Big('0.001'),
    tp_r_multiples: [Big(1), Big(2), Big(3)],
    tp_fractions: [Big(1).div(3), Big(1).div(3), Big(1).div(3)],
    require_htf_trend_alignment: true, stop_mode: 'ob_edge', min_confirmations: 0, // ob_edge: валидирован на ETH+AVAX, стоп за краем зоны + буфер (курсово-плаузибельно)
  },
  structure_htf: { fractal_wing: 2, min_gap_bars: 3 },
  structure_ltf: { fractal_wing: 2, min_gap_bars: 3 },
  liquidity: { eqh_tolerance: Big('0.0015'), liquidity_lookback: 10 },
  order_block: { impulse_min_pct: Big('0.01'), impulse_max_bars: 5, ob_max_pct: Big('0.06'), ob_zone_mode: 'candle', min_swept_swing_count: 1, enabled: true },
  range: { range_tolerance: Big('0.005'), min_touches: 2, swing_lookback: 10, enabled: false },
  fvg: { enabled: true, max_leg: 3, min_gap_pct: Big('0'), overlap_max: Big('0.5'), mitigation_pct: Big('0.5') },
};

function run() {
  const text = readFileSync(fixture_path, 'utf8');
  const { candles } = load_smc_candles(text);
  return run_smc_backtest({ ...params, candles });
}

describe('smc-backtest golden (ETH 1m slice)', () => {
  it('снапшот сводки и сделок первого прогона', () => {
    const res = run();
    const snapshot = {
      trades_total: res.summary.trades_total,
      wins: res.summary.wins,
      win_rate_pct: s8(res.summary.win_rate_pct),
      pnl_usd: s8(res.summary.pnl_usd),
      pnl_pct: s8(res.summary.pnl_pct),
      avg_r: s8(res.summary.avg_r),
      max_drawdown_pct: s8(res.summary.max_drawdown_pct),
      avg_hold_bars: s8(res.summary.avg_hold_bars),
      trades: res.trades.map((t) =>
        `${t.entry_ts} ${t.side} entry ${s8(t.entry_price)} stop ${s8(t.initial_stop)} exits ${t.exits.length} pnl ${s8(t.pnl_usd)} R ${s8(t.r_multiple)}`,
      ),
    };
    expect(snapshot).toMatchSnapshot();
  });

  it('причинность: закрытие и выходы не раньше входа', () => {
    const res = run();
    for (const t of res.trades) {
      expect(t.closed_ts).toBeGreaterThanOrEqual(t.entry_ts);
      for (const e of t.exits) expect(e.ts).toBeGreaterThanOrEqual(t.entry_ts);
    }
  });

  it('детерминизм: повторный прогон даёт идентичную сводку', () => {
    const a = run();
    const b = run();
    expect(s8(a.summary.pnl_usd)).toBe(s8(b.summary.pnl_usd));
    expect(a.summary.trades_total).toBe(b.summary.trades_total);
    expect(a.trades.map((t) => s8(t.pnl_usd))).toEqual(b.trades.map((t) => s8(t.pnl_usd)));
  });
});
