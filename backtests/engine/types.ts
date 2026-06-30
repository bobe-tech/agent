import type { Candle } from '../../core/domain/market/types.js';
import type { DomainPosition } from '../../core/domain/trading/types.js';
import type { DecisionAction } from '../../core/domain/strategy/types.js';
import type { NoStopDcaParams } from '../../core/domain/strategy/no-stop-dca.js';

// Входные данные одного прогона.
export interface BacktestInput {
  pair: string;
  candles: Candle[];          // минутные свечи по возрастанию ts
  params: NoStopDcaParams;
  start_balance_usd: number;
  spread_bps: number;
  fee_bps: number;
  slippage_bps: number;
  csv_name: string;
  csv_sha256: string;
  warmup_bars?: number;       // число закрытых H1-баров прогрева (дефолт — required_history стратегии)
}

// Точка кривой по тику.
export interface TickPoint {
  ts: number;                 // Unix-секунды UTC (ts минуты)
  action: DecisionAction;
  equity_usd: number;         // mark-to-market: USDT + base*mark
  mark: number;               // цена минуты (close)
  in_market: boolean;         // была ли активная позиция после тика
  capital_used_usd: number;   // вложено в активную позицию (opened_amount) или 0
  crsi: number | null;
  hv: number | null;
  dv: number | null;
  adx_mult: number | null;
  live_close: number | null;
  high_24h: number | null;
}

// Свод-метрики прогона.
export interface BacktestMetrics {
  pnl_usd: number;
  pnl_pct: number;
  apr_pct: number;            // годовая доходность: (pnl_pct / дней прогона) * 365
  return_on_peak_pct: number;
  max_drawdown_pct: number;
  max_drawdown_usd: number;
  trades_total: number;
  trades_won: number;
  win_rate_pct: number;
  avg_trade_pnl_usd: number;
  worst_trade_pnl_usd: number;
  avg_adds: number;
  avg_hold_hours: number;
  max_hold_hours: number;
  time_in_market_pct: number;
  max_capital_used_usd: number;
  sharpe: number | null;
  sortino: number | null;
}

// Метаданные прогона (для строки backtests).
export interface BacktestRunMeta {
  pair: string;
  cadence: 'minute';
  csv_name: string;
  csv_sha256: string;
  candles_count: number;
  range_from: number;         // ts первой свечи
  range_to: number;           // ts последней свечи
  spread_bps: number;
  fee_bps: number;
  slippage_bps: number;
  start_balance_usd: number;
  params: NoStopDcaParams;
  warmup_bars: number;        // сколько закрытых H1-баров ушло на прогрев (метрики считаются после)
  active_from: number;        // ts первого активного тика (конец прогрева); 0 — прогрев не закончился
  duration_ms: number;
}

// Полный результат прогона.
export interface BacktestResult {
  run: BacktestRunMeta;
  metrics: BacktestMetrics;
  positions: DomainPosition[];
  ticks: TickPoint[];
}
