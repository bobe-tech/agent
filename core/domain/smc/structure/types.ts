// Типы детектора структуры рынка (по smart-money/04-struktura-rynka.md).
import type { Dec } from '../decimal.js';

export type SwingKind = 'high' | 'low';
export type SwingLabel = 'HH' | 'HL' | 'LH' | 'LL';
export type Trend = 'up' | 'down' | 'undefined';
export type BosDirection = 'up' | 'down';

// Подтверждённая разворотная точка (свинг).
export interface Swing {
  kind: SwingKind;
  label: SwingLabel | null; // null у самого первого свинга своего типа (не с чем сравнить)
  price: Dec;               // high для 'high', low для 'low'
  bar_index: number;        // порядковый индекс закрытого бара-экстремума
  ts: number;               // ts этого бара
}

// Слом структуры: тело свечи закрылось за уровнем свинга.
export interface BosEvent {
  direction: BosDirection;  // 'up' — close выше последней вершины, 'down' — ниже последней впадины
  broken_price: Dec;        // цена сломанного свинга
  broken_swing_ts: number;  // ts сломанного свинга
  ts: number;               // ts бара-слома
  close: Dec;               // close бара-слома
}

export interface StructureState {
  trend: Trend;
  swings: Swing[];          // принятые чередующиеся свинги по возрастанию ts
  last_high: Swing | null;
  last_low: Swing | null;
  last_bos: BosEvent | null;
}

export interface StructureParams {
  fractal_wing: number;     // бары с каждой стороны для фрактала (дефолт 2 = «окно 5»)
  min_gap_bars: number;     // мин. расстояние между свингами по индексу (дефолт 3)
}
