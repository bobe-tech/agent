import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { TimeframeBuilder } from '../../engine/timeframe-builder.js';
import type { SmcCandle } from '../../../core/domain/smc/market/types.js';

const m = (ts: number, o: number, h: number, l: number, c: number, v = 1): SmcCandle =>
  ({ ts, o: Big(o), h: Big(h), l: Big(l), c: Big(c), v: Big(v) });

describe('TimeframeBuilder', () => {
  it('собирает один 15м-бар из минуток (o первой, h/l экстремумы, c последней, v сумма)', () => {
    const b = new TimeframeBuilder(900);
    b.push(m(900, 10, 12, 9, 11));
    b.push(m(960, 11, 15, 8, 14));
    const { bars, closed } = b.push(m(1020, 14, 14, 13, 13));
    expect(closed).toBe(false);
    expect(bars).toHaveLength(1);
    expect(bars[0]!.ts).toBe(900);
    expect(bars[0]!.o.eq(10)).toBe(true);
    expect(bars[0]!.h.eq(15)).toBe(true);
    expect(bars[0]!.l.eq(8)).toBe(true);
    expect(bars[0]!.c.eq(13)).toBe(true);
    expect(bars[0]!.v.eq(3)).toBe(true);
  });

  it('closed=true и новый формирующийся бар при переходе границы 15м', () => {
    const b = new TimeframeBuilder(900);
    b.push(m(900, 10, 12, 9, 11));
    b.push(m(960, 11, 15, 8, 14));
    const { bars, closed } = b.push(m(1800, 14, 16, 14, 15)); // следующий 15м-бар (ts=1800)
    expect(closed).toBe(true);
    expect(bars).toHaveLength(2);
    // закрыт
    expect(bars[0]!.ts).toBe(900);
    expect(bars[0]!.o.eq(10)).toBe(true);
    expect(bars[0]!.h.eq(15)).toBe(true);
    expect(bars[0]!.l.eq(8)).toBe(true);
    expect(bars[0]!.c.eq(14)).toBe(true);
    expect(bars[0]!.v.eq(2)).toBe(true);
    // формирующийся
    expect(bars[1]!.ts).toBe(1800);
    expect(bars[1]!.o.eq(14)).toBe(true);
    expect(bars[1]!.h.eq(16)).toBe(true);
    expect(bars[1]!.l.eq(14)).toBe(true);
    expect(bars[1]!.c.eq(15)).toBe(true);
    expect(bars[1]!.v.eq(1)).toBe(true);
  });

  it('closed=false на самой первой минуте (закрывать нечего)', () => {
    const b = new TimeframeBuilder(3600);
    const { bars, closed } = b.push(m(3661, 10, 10, 10, 10));
    expect(closed).toBe(false);
    expect(bars).toHaveLength(1);
    expect(bars[0]!.ts).toBe(3600); // выравнивание на начало часа
  });

  it('строит 4ч-бар с выравниванием на границу периода', () => {
    const b = new TimeframeBuilder(14400);
    const { bars } = b.push(m(14400 + 130, 5, 6, 4, 5)); // 130с внутри 4ч-бара
    expect(bars[0]!.ts).toBe(14400);
  });

  it('бросает на некорректном периоде', () => {
    expect(() => new TimeframeBuilder(0)).toThrow();
    expect(() => new TimeframeBuilder(-60)).toThrow();
  });
});
