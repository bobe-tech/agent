import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { StructureTracker } from '../../../../domain/smc/structure/structure-tracker.js';
import type { StructureParams } from '../../../../domain/smc/structure/types.js';
import type { SmcCandle } from '../../../../domain/smc/market/types.js';

const P: StructureParams = { fractal_wing: 2, min_gap_bars: 3 };
const m = (ts: number, o: number, h: number, l: number, c: number, v = 1): SmcCandle =>
  ({ ts, o: Big(o), h: Big(h), l: Big(l), c: Big(c), v: Big(v) });
// (h+l)/2 — number-арифметика ТОЛЬКО для конструирования тестовой свечи (внутри m обернём в Big).
const bar = (ts: number, h: number, l: number): SmcCandle => m(ts, (h + l) / 2, h, l, (h + l) / 2);

describe('StructureTracker — слом структуры (BOS)', () => {
  it('фитиль за уровнем — НЕ слом, тело за уровнем — слом', () => {
    // формируем последнюю вершину = 100 (фрактал на индексе 2)
    const setup: SmcCandle[] = [
      bar(0, 90, 80), bar(60, 91, 81),
      bar(120, 100, 82), bar(180, 92, 82), bar(240, 91, 81),  // вершина 100 на индексе 2
    ];
    const t = new StructureTracker(P);
    for (const b of setup) t.push_closed_bar(b);
    expect(t.state().last_high?.price.eq(100)).toBe(true);

    // свеча сходила максимумом на 102, но закрылась на 99 → фитиль выше, слома нет
    const wick = t.push_closed_bar(m(300, 95, 102, 94, 99));
    expect(wick.bos).toBeUndefined();
    expect(t.state().last_bos).toBeNull();

    // следующая закрылась на 101 → тело выше 100 → BOS вверх
    const body = t.push_closed_bar(m(360, 99, 103, 98, 101));
    expect(body.bos).toMatchObject({ direction: 'up' });
    expect(body.bos!.broken_price.eq(100)).toBe(true);
    expect(body.bos!.close.eq(101)).toBe(true);
    expect(t.state().last_bos?.direction).toBe('up');
  });

  it('один и тот же свинг не даёт повторный BOS', () => {
    const setup: SmcCandle[] = [
      bar(0, 90, 80), bar(60, 91, 81),
      bar(120, 100, 82), bar(180, 92, 82), bar(240, 91, 81),
    ];
    const t = new StructureTracker(P);
    for (const b of setup) t.push_closed_bar(b);
    const first = t.push_closed_bar(m(300, 99, 103, 98, 101)); // BOS вверх
    const second = t.push_closed_bar(m(360, 101, 104, 100, 102)); // снова выше 100, но уже сломан
    expect(first.bos?.direction).toBe('up');
    expect(second.bos).toBeUndefined();
  });

  it('BOS вниз, когда тело закрылось ниже последней впадины', () => {
    const setup: SmcCandle[] = [
      bar(0, 30, 20), bar(60, 29, 19),
      bar(120, 28, 10), bar(180, 27, 18), bar(240, 26, 17),   // впадина 10 на индексе 2
    ];
    const t = new StructureTracker(P);
    for (const b of setup) t.push_closed_bar(b);
    expect(t.state().last_low?.price.eq(10)).toBe(true);
    const down = t.push_closed_bar(m(300, 15, 16, 8, 9)); // close 9 < 10
    expect(down.bos).toMatchObject({ direction: 'down' });
    expect(down.bos!.broken_price.eq(10)).toBe(true);
    expect(down.bos!.close.eq(9)).toBe(true);
  });
});
