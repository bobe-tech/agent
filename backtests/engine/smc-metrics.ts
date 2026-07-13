import Big from 'big.js';
import type { Dec } from '../../core/domain/smc/decimal.js';
import type { Trade } from '../../core/domain/smc/strategy/types.js';

export interface SmcSummary {
  trades_total: number;
  wins: number;
  win_rate_pct: Dec;
  pnl_usd: Dec;
  pnl_pct: Dec;
  avg_r: Dec;
  max_drawdown_pct: Dec;
  avg_hold_bars: Dec;
}

// Сводка по сделкам + просадка по кривой эквити. Все guard от деления на ноль. Значения — Big.
export function compute_smc_summary(
  trades: Trade[], equity_curve: { ts: number; equity: Dec }[], start_cash: Dec,
): SmcSummary {
  const n = trades.length;
  const wins = trades.filter((t) => t.pnl_usd.gt(0)).length;
  const pnl = trades.reduce((s, t) => s.plus(t.pnl_usd), Big(0));
  const avg_r = n ? trades.reduce((s, t) => s.plus(t.r_multiple), Big(0)).div(n) : Big(0);
  const avg_hold = n
    ? trades.reduce((s, t) => s.plus(Big(t.closed_ts - t.entry_ts).div(900)), Big(0)).div(n)
    : Big(0);
  let peak = start_cash;
  let maxdd = Big(0);
  for (const p of equity_curve) {
    if (p.equity.gt(peak)) peak = p.equity;
    const dd = peak.gt(0) ? peak.minus(p.equity).div(peak) : Big(0);
    if (dd.gt(maxdd)) maxdd = dd;
  }
  return {
    trades_total: n, wins,
    win_rate_pct: n ? Big(wins).div(n).times(100) : Big(0),
    pnl_usd: pnl,
    pnl_pct: start_cash.gt(0) ? pnl.div(start_cash).times(100) : Big(0),
    avg_r, max_drawdown_pct: maxdd.times(100), avg_hold_bars: avg_hold,
  };
}
