import type { Decision } from '../domain/strategy/types.js';
import type { Features, CrsiSample } from '../domain/market/types.js';
import type { DomainPosition } from '../domain/trading/types.js';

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

// Порт хранилища одного тика: live реализует pgsql-адаптерами, бэктест — memory-адаптерами.
export interface TickRepositories {
  load_position(pair: string): Promise<DomainPosition | null>;
  save_position(position: DomainPosition): Promise<DomainPosition>;
  append_journal(entry: DecisionJournalEntry): Promise<void>;
  // window_hours замыкается вызывающим из активных параметров (см. build_tick_deps).
  load_crsi_samples(pair: string, window_hours: number, now_sec: number): Promise<CrsiSample[]>;
}
