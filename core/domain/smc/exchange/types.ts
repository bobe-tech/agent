import type { Dec } from '../decimal.js';

export type Side = 'LONG' | 'SHORT';

// Исполнение (фактические числа после издержек).
export interface FuturesFill {
  size: Dec;   // база
  price: Dec;  // фактическая цена исполнения (с учётом slippage/spread)
  fee: Dec;    // комиссия в USDT
}

// Открытая позиция (агрегат).
export interface FuturesPosition {
  side: Side;
  size: Dec;         // текущий размер (база), > 0
  entry_price: Dec;  // средняя цена входа (с учётом издержек)
  realized_pnl: Dec; // накопленный реализованный PnL по закрытиям (USDT, знаковый)
}
