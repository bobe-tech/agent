import type { Side } from '../exchange/types.js';
import type { Dec } from '../decimal.js';

export interface StrategyParams {
  risk_pct: Dec;               // дефолт 0.01
  return_window_hours: number; // дефолт 24
  stop_buffer_pct: Dec;        // дефолт 0.001
  tp_r_multiples: Dec[];       // дефолт [1, 2, 3]
  tp_fractions: Dec[];         // дефолт [1/3, 1/3, 1/3]
  require_htf_trend_alignment: boolean;    // не входить против тренда HTF — курс
  stop_mode: 'ob_edge' | 'sweep_extreme'; // стоп за краем свечи-ОБ или за экстремумом свипа
  min_confirmations: number;               // мин. число подтверждений для входа (курс: «3–5 плюсов»)
}

export interface TradeExit {
  ts: number;
  price: Dec;
  size: Dec;
  reason: 'tp' | 'stop' | 'be';
}

export interface Trade {
  side: Side;
  entry_ts: number;
  entry_price: Dec;
  initial_stop: Dec;
  tp_prices: Dec[];
  exits: TradeExit[];
  pnl_usd: Dec;
  r_multiple: Dec;
  closed_ts: number;
  setup_type: string;        // тип сетапа зоны-источника входа
  confirmations: string[];   // теги-подтверждения, собранные на входе (+trend_aligned)
}
