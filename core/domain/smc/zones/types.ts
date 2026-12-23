import type { Dec } from '../decimal.js';
import type { SmcCandle } from '../market/types.js';

// Уровень ликвидности: значимый свинг или кластер близких свингов (EQH/EQL).
export interface LiquidityLevel {
  kind: 'high' | 'low';
  price: Dec;           // для EQH — максимум цен кластера, для EQL — минимум
  ts_first: number;
  ts_last: number;
  swing_count: number;  // ≥2 → EQH/EQL
  equal: boolean;
  swept: boolean;
  swept_ts: number | null;
}

// Событие снятия уровня (фитилём).
export interface SweepEvent {
  level: LiquidityLevel; // снимок уровня на момент свипа
  ts: number;            // ts бара-свипа
  bar: SmcCandle;
}

export type ObDirection = 'short' | 'long';

// Ордерблок: зона входа. short = медвежий (сверху), long = бычий (снизу).
export interface OrderBlock {
  direction: ObDirection;
  top: Dec;
  bottom: Dec;
  ob_bar_ts: number;         // ts свечи-ордерблока
  swept_level_price: Dec;    // какой уровень сняли перед ОБ
  sweep_ts: number;
  impulse_pct: Dec;          // фактическое смещение импульса
  created_ts: number;        // ts бара подтверждения ОБ
  extreme: Dec;              // экстремум свипа/импульса — хай снятия для short / лой для long; для стопа «за свипом»
  from_range: boolean;       // зона от границы боковика — Spring/UTAD, освобождается от фильтра тренда
  setup_type: string;        // тип сетапа: 'order_block' | 'spring' | 'utad'
  confirmations: string[];   // теги-подтверждения, собранные при формировании зоны
}

// Боковик (range): границы из кластеров близких свингов.
export interface Range {
  top: Dec;
  bottom: Dec;
  top_touches: number;
  bottom_touches: number;
  ts_start: number;
}

export interface RangeParams {
  range_tolerance: Dec;  // допуск близости цен кластера, доля цены
  min_touches: number;   // мин. число касаний границы для валидного кластера
  swing_lookback: number;// сколько последних свингов держим по типу
  enabled: boolean;      // тоггл: включён ли детектор боковика (Spring/UTAD)
}

export interface LiquidityParams {
  eqh_tolerance: Dec;         // допуск «равенства», доля цены (дефолт 0.0015)
  liquidity_lookback: number; // сколько последних уровней держим по типу (дефолт 10)
}

export interface OrderBlockParams {
  impulse_min_pct: Dec;      // мин. смещение импульса (дефолт 0.01)
  impulse_max_bars: number;  // окно импульса в барах (дефолт 5)
  ob_max_pct: Dec;           // макс. размер ОБ (дефолт 0.06)
  ob_zone_mode: 'candle' | 'level_to_extreme';
  min_swept_swing_count: number; // мин. swing_count снятого уровня для валидности ОБ; 1 = без фильтра значимости, ≥2 = требовать кластер EQH/EQL
  enabled: boolean;          // тоггл: включён ли детектор ордерблоков
}

// Fair Value Gap (имбаланс): разрыв справедливой стоимости.
export interface FVG {
  direction: 'bull' | 'bear';
  top: Dec;
  bottom: Dec;
  ts_start: number;   // ts свечи c1 (до импульсной ноги)
  ts_end: number;     // ts свечи c3 (после ноги)
  mitigated: boolean;
}

export interface FvgParams {
  enabled: boolean;      // тоггл детекции FVG (деф. true)
  max_leg: number;       // макс. импульсных свеч в ноге для объединения (деф. 3)
  min_gap_pct: Dec;      // мин. высота зоны, доля цены (деф. 0 = любая)
  overlap_max: Dec;      // макс. overlap_ratio соседних свеч ноги (деф. 0.5)
  mitigation_pct: Dec;   // доля высоты зоны для закрытия FVG (деф. 0.5)
}
