import type { SmcCandle } from '../market/types.js';
import type { Dec } from '../decimal.js';
import type {
  Swing, SwingKind, SwingLabel, Trend, BosEvent, StructureState, StructureParams,
} from './types.js';

interface IndexedBar { bar: SmcCandle; index: number; }

// Потоковый детектор структуры: кормится ЗАКРЫТЫМИ барами по одному.
// Свинг = строгий 5-барный фрактал (подтверждается с лагом fractal_wing баров справа).
// Свинги фильтруются в чередующийся зигзаг (мин. расстояние min_gap_bars), размечаются HH/HL/LH/LL.
export class StructureTracker {
  private readonly buf: IndexedBar[] = [];   // окно последних (2*wing+1) баров
  private count = 0;                          // сколько закрытых баров подано
  private readonly swings: Swing[] = [];      // принятые чередующиеся свинги
  private last_high: Swing | null = null;
  private last_low: Swing | null = null;
  private last_bos: BosEvent | null = null;
  private high_broken = false;                // текущая вершина уже дала BOS вверх
  private low_broken = false;                 // текущая впадина уже дала BOS вниз

  constructor(private readonly params: StructureParams) {}

  push_closed_bar(bar: SmcCandle): { swing?: Swing; bos?: BosEvent } {
    const w = this.params.fractal_wing;
    const index = this.count++;
    this.buf.push({ bar, index });
    if (this.buf.length > 2 * w + 1) this.buf.shift();

    const result: { swing?: Swing; bos?: BosEvent } = {};

    if (this.buf.length === 2 * w + 1) {
      const center = this.buf[w]!;
      const kind = this.classify_fractal(w);
      if (kind) {
        const swing = this.accept_fractal(kind, center);
        if (swing) result.swing = swing;
      }
    }

    const bos = this.detect_bos(bar);
    if (bos) { this.last_bos = bos; result.bos = bos; }

    return result;
  }

  state(): StructureState {
    return {
      trend: this.trend(),
      swings: this.swings.map((s) => ({ ...s })),
      last_high: this.last_high ? { ...this.last_high } : null,
      last_low: this.last_low ? { ...this.last_low } : null,
      last_bos: this.last_bos ? { ...this.last_bos } : null,
    };
  }

  // Центр буфера — строгий максимум/минимум своего окна?
  private classify_fractal(w: number): SwingKind | null {
    const c = this.buf[w]!.bar;
    let is_high = true;
    let is_low = true;
    for (let k = 0; k < this.buf.length; k++) {
      if (k === w) continue;
      if (this.buf[k]!.bar.h.gte(c.h)) is_high = false;
      if (this.buf[k]!.bar.l.lte(c.l)) is_low = false;
    }
    // Вырожденный «внешний бар» (центр одновременно строгий максимум И минимум):
    // приоритет отдаётся 'high' намеренно, так как проверяется первым.
    if (is_high) return 'high';
    if (is_low) return 'low';
    return null;
  }

  // Встроить подтверждённый фрактал в чередующийся зигзаг. Возвращает изменённый/новый свинг или null.
  private accept_fractal(kind: SwingKind, center: IndexedBar): Swing | null {
    const price = kind === 'high' ? center.bar.h : center.bar.l;
    const last = this.swings[this.swings.length - 1];

    if (!last) {
      return this.push_swing(kind, price, center);
    }

    if (last.kind === kind) {
      // тот же тип без противоположного между — оставляем более экстремальный
      const more_extreme = kind === 'high' ? price.gt(last.price) : price.lt(last.price);
      if (!more_extreme) return null;
      last.price = price;
      last.bar_index = center.index;
      last.ts = center.bar.ts;
      this.relabel(this.swings.length - 1);
      this.mark_reference(last);
      return last;
    }

    // противоположный тип — проверяем минимальное расстояние
    if (center.index - last.bar_index < this.params.min_gap_bars) return null;
    return this.push_swing(kind, price, center);
  }

  private push_swing(kind: SwingKind, price: Dec, center: IndexedBar): Swing {
    const swing: Swing = { kind, label: null, price, bar_index: center.index, ts: center.bar.ts };
    this.swings.push(swing);
    this.relabel(this.swings.length - 1);
    this.mark_reference(swing);
    return swing;
  }

  // Обновить last_high/last_low на самый свежий свинг соответствующего типа и сбросить флаг слома.
  private mark_reference(swing: Swing): void {
    if (swing.kind === 'high') { this.last_high = swing; this.high_broken = false; }
    else { this.last_low = swing; this.low_broken = false; }
  }

  // Слом структуры по ТЕЛУ (close) относительно последнего свинга. Фитиль за уровнем — не слом.
  // Каждый свинг ломается не более одного раза (флаги high_broken/low_broken).
  private detect_bos(bar: SmcCandle): BosEvent | null {
    if (this.last_high && !this.high_broken && bar.c.gt(this.last_high.price)) {
      this.high_broken = true;
      return {
        direction: 'up', broken_price: this.last_high.price,
        broken_swing_ts: this.last_high.ts, ts: bar.ts, close: bar.c,
      };
    }
    if (this.last_low && !this.low_broken && bar.c.lt(this.last_low.price)) {
      this.low_broken = true;
      return {
        direction: 'down', broken_price: this.last_low.price,
        broken_swing_ts: this.last_low.ts, ts: bar.ts, close: bar.c,
      };
    }
    return null;
  }

  // Пересчитать метку свинга на позиции pos относительно предыдущего свинга того же типа.
  private relabel(pos: number): void {
    const s = this.swings[pos]!;
    let prev: Swing | null = null;
    for (let i = pos - 1; i >= 0; i--) {
      if (this.swings[i]!.kind === s.kind) { prev = this.swings[i]!; break; }
    }
    s.label = this.label_for(s.kind, s.price, prev);
  }

  private label_for(kind: SwingKind, price: Dec, prev: Swing | null): SwingLabel | null {
    if (!prev) return null;
    if (kind === 'high') return price.gt(prev.price) ? 'HH' : 'LH';
    return price.gt(prev.price) ? 'HL' : 'LL';
  }

  private trend(): Trend {
    if (this.last_high?.label === 'HH' && this.last_low?.label === 'HL') return 'up';
    if (this.last_high?.label === 'LH' && this.last_low?.label === 'LL') return 'down';
    return 'undefined';
  }
}
