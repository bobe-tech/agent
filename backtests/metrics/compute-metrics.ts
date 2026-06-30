import { adds_count, order_ts } from '../../core/domain/trading/position.js';
import type { DomainPosition } from '../../core/domain/trading/types.js';
import type { MemoryStore } from '../adapters/memory-store.js';
import type { BacktestInput, BacktestMetrics, TickPoint } from '../engine/types.js';

const HOUR = 3600;

function mean(xs: number[]): number {
  return xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;
}

function std(xs: number[]): number {
  if (xs.length < 2) return 0;
  const mu = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - mu) ** 2)));
}

// Максимальная просадка кривой equity: модуль и процент от достигнутого пика.
function drawdown(ticks: TickPoint[]): { usd: number; pct: number } {
  let peak = -Infinity;
  let max_usd = 0;
  let max_pct = 0;
  for (const t of ticks) {
    if (t.equity_usd > peak) peak = t.equity_usd;
    const dd_usd = peak - t.equity_usd;
    const dd_pct = peak > 0 ? (dd_usd / peak) * 100 : 0;
    if (dd_usd > max_usd) max_usd = dd_usd;
    if (dd_pct > max_pct) max_pct = dd_pct;
  }
  return { usd: max_usd, pct: max_pct };
}

// Часовые доходности из кривой equity (последняя точка в каждом часе) — для грубого Sharpe/Sortino.
function hourly_returns(ticks: TickPoint[]): number[] {
  const by_hour = new Map<number, number>();
  for (const t of ticks) by_hour.set(Math.floor(t.ts / HOUR), t.equity_usd);
  const equities = [...by_hour.entries()].sort((a, b) => a[0] - b[0]).map(([, e]) => e);
  const rets: number[] = [];
  for (let i = 1; i < equities.length; i++) {
    const prev = equities[i - 1]!;
    if (prev > 0) rets.push(equities[i]! / prev - 1);
  }
  return rets;
}

const ANNUALIZE = Math.sqrt(24 * 365); // часовой → годовой множитель (грубо)

export function compute_metrics(store: MemoryStore, input: BacktestInput): BacktestMetrics {
  const ticks = store.ticks();
  const final_equity = ticks.length > 0 ? ticks[ticks.length - 1]!.equity_usd : input.start_balance_usd;
  const pnl_usd = final_equity - input.start_balance_usd;
  const pnl_pct = input.start_balance_usd > 0 ? (pnl_usd / input.start_balance_usd) * 100 : 0;

  // APR: годовая доходность = (доходность за период / число дней) * 365 — средняя доходность в день,
  // экстраполированная на год. Период = АКТИВНЫЙ (после прогрева): по ts первого/последнего записанного
  // тика (тики прогрева в store не пишутся). Так warmup не разбавляет годовую доходность.
  const span_days = ticks.length > 1
    ? (ticks[ticks.length - 1]!.ts - ticks[0]!.ts) / 86400
    : 0;
  const apr_pct = span_days > 0 ? (pnl_pct / span_days) * 365 : 0;

  const dd = drawdown(ticks);
  const max_capital_used_usd = ticks.reduce((mx, t) => Math.max(mx, t.capital_used_usd), 0);
  const return_on_peak_pct = max_capital_used_usd > 0 ? (pnl_usd / max_capital_used_usd) * 100 : 0;
  const time_in_market_pct = ticks.length > 0 ? (ticks.filter((t) => t.in_market).length / ticks.length) * 100 : 0;

  const closed: DomainPosition[] = store.all_positions().filter((p) => p.status === 'completed');
  const pnls = closed.map((p) => p.realized_pnl_usd ?? 0);
  const trades_total = closed.length;
  const trades_won = pnls.filter((x) => x > 0).length;
  const win_rate_pct = trades_total > 0 ? (trades_won / trades_total) * 100 : 0;
  const avg_trade_pnl_usd = mean(pnls);
  const worst_trade_pnl_usd = pnls.length > 0 ? Math.min(...pnls) : 0;
  const avg_adds = trades_total > 0 ? mean(closed.map((p) => adds_count(p.orders))) : 0;

  const holds: number[] = [];
  for (const p of closed) {
    const open_ts = order_ts(p.orders, 'open');
    const close_ts = order_ts(p.orders, 'close');
    if (open_ts != null && close_ts != null) holds.push((close_ts - open_ts) / HOUR);
  }
  const avg_hold_hours = mean(holds);
  const max_hold_hours = holds.length > 0 ? Math.max(...holds) : 0;

  const rets = hourly_returns(ticks);
  const sd = std(rets);
  const downside = std(rets.filter((r) => r < 0));
  const sharpe = sd > 0 ? (mean(rets) / sd) * ANNUALIZE : null;
  const sortino = downside > 0 ? (mean(rets) / downside) * ANNUALIZE : null;

  return {
    pnl_usd, pnl_pct, apr_pct, return_on_peak_pct,
    max_drawdown_pct: dd.pct, max_drawdown_usd: dd.usd,
    trades_total, trades_won, win_rate_pct, avg_trade_pnl_usd, worst_trade_pnl_usd,
    avg_adds, avg_hold_hours, max_hold_hours, time_in_market_pct, max_capital_used_usd,
    sharpe, sortino,
  };
}
