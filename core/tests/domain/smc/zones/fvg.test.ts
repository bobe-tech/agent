import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { FVGDetector } from '../../../../domain/smc/zones/fvg.js';
import type { FvgParams } from '../../../../domain/smc/zones/types.js';
import type { SmcCandle } from '../../../../domain/smc/market/types.js';

const P: FvgParams = { enabled: true, max_leg: 3, min_gap_pct: Big('0'), overlap_max: Big('0.5'), mitigation_pct: Big('0.5') };
const m = (ts: number, o: number, h: number, l: number, c: number): SmcCandle =>
  ({ ts, o: Big(o), h: Big(h), l: Big(l), c: Big(c), v: Big(1) });

describe('FVGDetector', () => {
  it('бычий 1-свечный FVG: c3.low > c1.high → зона [c1.high, c3.low]', () => {
    const d = new FVGDetector(P);
    d.push_closed_bar(m(0, 100, 101, 99, 100));      // c1: high=101
    d.push_closed_bar(m(60, 101, 110, 101, 109));    // c2: импульс вверх (растущая)
    const out = d.push_closed_bar(m(120, 109, 112, 103, 111)); // c3: low=103 > 101
    expect(out).toHaveLength(1);
    expect(out[0]!.direction).toBe('bull');
    expect(out[0]!.bottom.eq(101)).toBe(true);       // c1.high
    expect(out[0]!.top.eq(103)).toBe(true);          // c3.low
    expect(d.active()).toHaveLength(1);
  });

  it('медвежий 1-свечный FVG: c3.high < c1.low → зона [c3.high, c1.low]', () => {
    const d = new FVGDetector(P);
    d.push_closed_bar(m(0, 100, 101, 99, 100));      // c1: low=99
    d.push_closed_bar(m(60, 99, 99, 90, 91));        // c2: импульс вниз (падающая)
    const out = d.push_closed_bar(m(120, 91, 97, 88, 89)); // c3: high=97 < 99
    expect(out).toHaveLength(1);
    expect(out[0]!.direction).toBe('bear');
    expect(out[0]!.top.eq(99)).toBe(true);           // c1.low
    expect(out[0]!.bottom.eq(97)).toBe(true);        // c3.high
  });

  it('нет разрыва (c3.low ≤ c1.high) → FVG нет', () => {
    const d = new FVGDetector(P);
    d.push_closed_bar(m(0, 100, 105, 99, 104));      // c1: high=105
    d.push_closed_bar(m(60, 104, 110, 104, 109));    // c2 вверх
    const out = d.push_closed_bar(m(120, 109, 112, 104, 111)); // c3.low=104 ≤ 105
    expect(out).toHaveLength(0);
  });

  it('объединение 2 свеч (чистая лесенка вниз) → одна широкая зона [c3.high, c1.low]', () => {
    const d = new FVGDetector(P);
    d.push_closed_bar(m(0, 100, 101, 99, 100));      // c1: low=99
    d.push_closed_bar(m(60, 99, 99, 95, 96));         // нога1 вниз
    d.push_closed_bar(m(120, 96, 96, 92, 93));        // нога2 вниз (лесенка, малое перекрытие)
    const out = d.push_closed_bar(m(180, 93, 97, 90, 91)); // c3: high=97 < 99
    expect(out).toHaveLength(1);
    expect(out[0]!.direction).toBe('bear');
    expect(out[0]!.top.eq(99)).toBe(true);           // c1.low
    expect(out[0]!.bottom.eq(97)).toBe(true);        // c3.high
  });

  it('встречная свеча в ноге → объединение запрещено, узкий 1-свечный не образуется', () => {
    const d = new FVGDetector(P);
    d.push_closed_bar(m(0, 100, 101, 99, 100));      // c1
    d.push_closed_bar(m(60, 99, 99, 95, 96));         // вниз
    d.push_closed_bar(m(120, 95, 99, 94, 98));        // ВВЕРХ (встречная, растущая)
    const out = d.push_closed_bar(m(180, 98, 100, 96, 97)); // c3.high=100, не < 99
    expect(out).toHaveLength(0);
  });

  it('митигация: заход цены ≥ mitigation_pct высоты → FVG закрыт (не в active)', () => {
    const d = new FVGDetector(P);
    d.push_closed_bar(m(0, 100, 101, 99, 100));      // c1
    d.push_closed_bar(m(60, 101, 110, 101, 109));    // c2 вверх
    d.push_closed_bar(m(120, 109, 112, 103, 111));   // c3 → бычий FVG [101,103], высота 2
    expect(d.active()).toHaveLength(1);
    // цена заходит вниз в зону: low=101.9, проникновение = 103-101.9 = 1.1 ≥ 0.5*2=1 → закрыт
    d.push_closed_bar(m(180, 104, 105, 101.9, 104));
    expect(d.active()).toHaveLength(0);
  });

  it('enabled:false → детектор молчит', () => {
    const d = new FVGDetector({ ...P, enabled: false });
    d.push_closed_bar(m(0, 100, 101, 99, 100));
    d.push_closed_bar(m(60, 101, 110, 101, 109));
    const out = d.push_closed_bar(m(120, 109, 112, 103, 111));
    expect(out).toHaveLength(0);
    expect(d.active()).toHaveLength(0);
  });
});
