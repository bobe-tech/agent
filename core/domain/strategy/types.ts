import type { Candle, Quote, Features, CrsiSample } from '../market/types.js';
import type { DomainPosition } from '../trading/types.js';

export type DecisionAction = 'OPEN_LONG' | 'ADD' | 'CLOSE' | 'HOLD';

export interface Decision {
  action: DecisionAction;
  size_usd?: number;          // для OPEN_LONG/ADD (USDT)
  price?: number;             // ask для покупки, bid для продажи
  reason: string;             // причина (русский)
  expected_move_pct?: number; // целевой тейк-профит, %
  features_snapshot: Features;
}

export interface StrategyInput<P = unknown> {
  candles: Candle[];          // история ascending, достаточная для required_history
  quote: Quote;               // { bid, ask } от биржи
  position: DomainPosition | null;
  params: P;
  now: number;                // UTC-секунды (детерминизм)
  crsi_samples: CrsiSample[]; // сохранённые живые отсчёты CRSI для crsi_min (источник: журнал/накопитель)
}

export interface Strategy<P = unknown> {
  readonly name: string;
  readonly required_history: number;
  decide(input: StrategyInput<P>): Decision;
}
