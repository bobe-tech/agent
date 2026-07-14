import Big from 'big.js';
import type { Trade } from '../../core/domain/smc/strategy/types.js';
import { s8 } from '../../core/domain/smc/decimal.js';

// Свод по срезу сделок: количество, победы, винрейт, средний R, суммарный PnL.
// Числа хранятся как number (для печати), но считаются на Big без float.
export interface Bucket {
  key: string;
  count: number;
  wins: number;
  win_rate_pct: number;
  avg_r: number;
  pnl_usd: number;
}

export interface TradeAnalysis {
  total: Bucket;
  by_setup: Bucket[];
  by_confirmation: Bucket[];
}

// Посчитать свод по подмножеству сделок. Все агрегаты — на Big, результат — number.
function bucket(key: string, subset: Trade[]): Bucket {
  const count = subset.length;
  const wins = subset.filter((t) => t.pnl_usd.gt(0)).length;
  // винрейт — отношение целых wins/count (доля прибыльных сделок), а не денежный Big-агрегат
  const win_rate_pct = count === 0 ? 0 : (wins / count) * 100;
  const pnl_sum = subset.reduce((acc, t) => acc.plus(t.pnl_usd), Big(0));
  const r_sum = subset.reduce((acc, t) => acc.plus(t.r_multiple), Big(0));
  const avg_r = count === 0 ? Big(0) : r_sum.div(count);
  return {
    key,
    count,
    wins,
    win_rate_pct,
    avg_r: Number(avg_r.toFixed(8)),
    pnl_usd: Number(pnl_sum.toFixed(8)),
  };
}

// Свод по срезам: общий, по типу сетапа, по каждому тегу-подтверждению.
export function analyze_trades(trades: Trade[]): TradeAnalysis {
  const total = bucket('total', trades);

  // Группировка по setup_type.
  const setup_keys: string[] = [];
  for (const t of trades) if (!setup_keys.includes(t.setup_type)) setup_keys.push(t.setup_type);
  const by_setup = setup_keys
    .map((k) => bucket(k, trades.filter((t) => t.setup_type === k)))
    .sort((a, b) => b.count - a.count);

  // Для каждого уникального тега-подтверждения — подмножество сделок, где тег присутствует.
  const conf_keys: string[] = [];
  for (const t of trades) for (const c of t.confirmations) if (!conf_keys.includes(c)) conf_keys.push(c);
  const by_confirmation = conf_keys
    .map((k) => bucket(k, trades.filter((t) => t.confirmations.includes(k))))
    .sort((a, b) => b.count - a.count);

  return { total, by_setup, by_confirmation };
}

// Человекочитаемый дамп одной сделки (сторона/тип/подтверждения/вход/стоп/тейки/выходы/R).
export function format_trade(t: Trade): string {
  const iso = new Date(t.entry_ts * 1000).toISOString();
  const confs = t.confirmations.length ? t.confirmations.join('+') : '—';
  const tps = t.tp_prices.map((p) => s8(p)).join(', ');
  const reasons = t.exits.map((e) => e.reason).join(', ');
  return (
    `${t.side} ${t.setup_type} [${confs}] ` +
    `entry ${s8(t.entry_price)} stop ${s8(t.initial_stop)} ` +
    `tp [${tps}] exits ${t.exits.length} (${reasons}) ` +
    `R ${s8(t.r_multiple)} pnl ${s8(t.pnl_usd)} usd @ ${iso}`
  );
}
