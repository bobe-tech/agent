// Доменные типы торговли: чистые in-memory структуры (без SQL/блокчейна).

// Исполнение ордера — фактические суммы из приёмки сделки.
export interface Fill {
  filled_size: number;    // база
  filled_amount: number;  // котировка (USDT)
  filled_price: number;
  tx_id?: string;
}

// Доменный ордер: одна нога позиции (open/add/close).
export interface DomainOrder {
  id: string;
  action: 'open' | 'add' | 'close';
  status: 'pending' | 'filled' | 'cancelled';
  requested_size: number | null;
  requested_amount: number | null;
  requested_price: number | null;
  filled_size: number | null;
  filled_amount: number | null;
  filled_price: number | null;
  ts: number;
}

// Доменная позиция: агрегаты считаются из filled-ордеров.
export interface DomainPosition {
  id?: string;            // id позиции из БД (проставляется адаптером после save_position)
  pair: string;
  side: 'LONG';
  status: 'active' | 'completed' | 'cancelled';
  orders: DomainOrder[];
  opened_size: number;
  opened_amount: number;
  opened_price: number | null;
  closed_size: number | null;
  closed_amount: number | null;
  closed_price: number | null;
  realized_pnl_usd: number | null;
  realized_pnl_pct: number | null;
  error: boolean;
}
