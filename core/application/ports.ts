import type { Decision } from '../domain/strategy/types.js';
import type { Features } from '../domain/market/types.js';

// Запись журнала решений: один тик стратегии (для аудита и обучения).
export interface DecisionJournalEntry {
  pair: string;
  ts: number;
  action: Decision['action'];
  features: Features;
  bid: number;
  ask: number;
  reason: string;
  position_id: string | null;
}
