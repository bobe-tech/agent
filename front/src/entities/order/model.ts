export interface Order {
  id: string;
  created_at: string;
  position_id: string;
  pair: string;
  side: 'LONG' | 'SHORT';
  action: 'open' | 'add' | 'close';
  status: 'active' | 'completed' | 'cancelled';
  status_at: string | null;
  requested_size: string | null;
  requested_amount: string | null;
  requested_price: string | null;
  filled_size: string | null;
  filled_amount: string | null;
  filled_price: string | null;
  tx_id: string | null;
  params_version: number | null;
  reason: string | null;
}
