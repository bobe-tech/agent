import type { Dec } from '../decimal.js';

// Свеча SMC-конвейера: значения — Big.js (Dec), ts — Unix-секунды (целое).
export interface SmcCandle {
  ts: number;
  o: Dec;
  h: Dec;
  l: Dec;
  c: Dec;
  v: Dec;
}
