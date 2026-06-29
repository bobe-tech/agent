import type { Quote } from '../market/types.js';
import type { Fill } from '../trading/types.js';

export interface OrderRequest {
  pair: string;
  side: 'buy' | 'sell';
  amount_quote?: number; // покупка: USDT на вход
  amount_base?: number;  // продажа: база на выход
  price: number;         // референсная цена (ask для buy, bid для sell)
}

export interface Exchange {
  get_quote(pair: string): Promise<Quote>;
  place_market_order(req: OrderRequest): Promise<Fill>;
  get_balance(asset: string): Promise<number>;
}
