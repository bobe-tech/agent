import Big from 'big.js';
import type { SmcCandle } from '../market/types.js';
import type { Dec } from '../decimal.js';
import type { FVG, FvgParams } from './types.js';

// Детектор имбаланса (FVG) на потоке закрытых баров. На каждой свече как c3 (свеча ПОСЛЕ импульса)
// ищет самый широкий валидный разрыв с однонаправленной ногой до max_leg свеч и чистым переходом.
// Копит активные (незакрытые) зоны, трекает митигацию входом цены в зону.
export class FVGDetector {
  private readonly buf: SmcCandle[] = [];
  private readonly zones: FVG[] = [];
  private readonly buf_max: number;

  constructor(private readonly params: FvgParams) {
    this.buf_max = params.max_leg + 2; // c1 + до max_leg импульсных + c3
  }

  push_closed_bar(bar: SmcCandle): FVG[] {
    if (!this.params.enabled) return [];
    this.update_mitigation(bar);          // 1) сначала митигация активных зон
    this.buf.push(bar);                   // 2) добавить бар
    if (this.buf.length > this.buf_max) this.buf.shift();
    const created = this.detect();        // 3) детекция, где последний бар = c3
    for (const f of created) this.zones.push(f);
    return created;
  }

  // Активные (незакрытые) зоны — копии.
  active(): FVG[] {
    return this.zones.filter((f) => !f.mitigated).map((f) => ({ ...f }));
  }

  // Найти самый широкий валидный разрыв, где последний бар буфера — свеча c3.
  private detect(): FVG[] {
    const n = this.buf.length;
    const c3i = n - 1;
    const c3 = this.buf[c3i]!;
    let best: FVG | null = null;
    for (let leg = 1; leg <= this.params.max_leg; leg++) {
      const c1i = c3i - leg - 1;
      if (c1i < 0) break;
      const c1 = this.buf[c1i]!;
      const leg_bars = this.buf.slice(c1i + 1, c3i); // импульсные свечи между c1 и c3
      const bull = this.leg_direction(leg_bars);     // true/false/null
      if (bull === null) continue;
      if (!this.clean_transition(leg_bars)) continue;
      let top: Dec;
      let bottom: Dec;
      let dir: 'bull' | 'bear';
      if (bull) {
        if (!c3.l.gt(c1.h)) continue;
        dir = 'bull'; top = c3.l; bottom = c1.h;
      } else {
        if (!c3.h.lt(c1.l)) continue;
        dir = 'bear'; top = c1.l; bottom = c3.h;
      }
      const height = top.minus(bottom);
      if (height.div(bottom).lt(this.params.min_gap_pct)) continue;
      if (!best || height.gt(best.top.minus(best.bottom))) {
        best = { direction: dir, top, bottom, ts_start: c1.ts, ts_end: c3.ts, mitigated: false };
      }
    }
    return best ? [best] : [];
  }
  // ПРИМ.: `Dec` импортирован из `../decimal.js`; `Big(0)` — из default-импорта big.js.

  // Направление ноги: true=все растущие, false=все падающие, null=смешанное/пустое.
  private leg_direction(leg_bars: SmcCandle[]): boolean | null {
    if (leg_bars.length === 0) return null;
    if (leg_bars.every((b) => b.c.gt(b.o))) return true;
    if (leg_bars.every((b) => b.c.lt(b.o))) return false;
    return null;
  }

  // Чистый переход: перекрытие каждой соседней пары свеч ноги ≤ overlap_max доли меньшего диапазона.
  private clean_transition(leg_bars: SmcCandle[]): boolean {
    for (let i = 1; i < leg_bars.length; i++) {
      const a = leg_bars[i - 1]!;
      const b = leg_bars[i]!;
      const lo = a.l.gt(b.l) ? a.l : b.l;   // max(low)
      const hi = a.h.lt(b.h) ? a.h : b.h;   // min(high)
      const overlap = hi.gt(lo) ? hi.minus(lo) : Big(0);
      const range_a = a.h.minus(a.l);
      const range_b = b.h.minus(b.l);
      const min_range = range_a.lt(range_b) ? range_a : range_b;
      if (min_range.lte(0)) continue;
      if (overlap.div(min_range).gt(this.params.overlap_max)) return false;
    }
    return true;
  }

  // Митигация: проникновение цены в зону ≥ mitigation_pct высоты → зона закрыта.
  private update_mitigation(bar: SmcCandle): void {
    for (const f of this.zones) {
      if (f.mitigated) continue;
      const height = f.top.minus(f.bottom);
      if (height.lte(0)) { f.mitigated = true; continue; }
      const penetration = f.direction === 'bull'
        ? f.top.minus(bar.l)     // бычью зону закрывает движение ВНИЗ (low ниже top)
        : bar.h.minus(f.bottom); // медвежью — движение ВВЕРХ (high выше bottom)
      if (penetration.lte(0)) continue;
      if (penetration.div(height).gte(this.params.mitigation_pct)) f.mitigated = true;
    }
  }
}
