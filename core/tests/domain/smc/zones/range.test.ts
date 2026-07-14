import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { RangeDetector } from '../../../../domain/smc/zones/range.js';
import type { RangeParams } from '../../../../domain/smc/zones/types.js';
import type { Swing } from '../../../../domain/smc/structure/types.js';
import type { SmcCandle } from '../../../../domain/smc/market/types.js';

const P: RangeParams = { range_tolerance: Big('0.005'), min_touches: 2, swing_lookback: 10, enabled: true };
const sw = (kind: 'high' | 'low', price: number, ts: number): Swing => ({ kind, label: null, price: Big(price), bar_index: 0, ts });
const m = (ts: number, o: number, h: number, l: number, c: number, v = 1): SmcCandle => ({ ts, o: Big(o), h: Big(h), l: Big(l), c: Big(c), v: Big(v) });

// Построить активный боковик [90 .. 100.3] из 2+2 касаний.
function ranged() {
  const d = new RangeDetector(P);
  d.add_swing(sw('high', 100, 100));
  d.add_swing(sw('low', 90, 160));
  d.add_swing(sw('high', 100.3, 220));   // 0.3% от 100 → кластер верха, top=100.3
  d.add_swing(sw('low', 90.2, 280));     // кластер низа, bottom=90
  return d;
}

describe('RangeDetector', () => {
  it('строит боковик из кластеров свингов (top=max хаёв, bottom=min лоёв)', () => {
    const r = ranged().active_range();
    expect(r).not.toBeNull();
    expect(r!.top.eq(Big('100.3'))).toBe(true);
    expect(r!.bottom.eq(90)).toBe(true);
    expect(r!.top_touches).toBe(2);
    expect(r!.bottom_touches).toBe(2);
  });

  it('мало касаний → боковика нет', () => {
    const d = new RangeDetector(P);
    d.add_swing(sw('high', 100, 100));
    d.add_swing(sw('low', 90, 160));
    expect(d.active_range()).toBeNull(); // по 1 касанию
  });

  it('Spring: фитиль ниже низа + закрытие внутрь → long-зона from_range, extreme=low', () => {
    const d = ranged();
    const out = d.check(m(340, 91, 92, 89.5, 91)); // low 89.5<90, close 91>90
    expect(out).toHaveLength(1);
    expect(out[0]!.direction).toBe('long');
    expect(out[0]!.from_range).toBe(true);
    expect(out[0]!.extreme.eq(Big('89.5'))).toBe(true);
    expect(out[0]!.bottom.eq(Big('89.5'))).toBe(true);
    expect(out[0]!.top.eq(90)).toBe(true);
    expect(out[0]!.setup_type).toBe('spring');
    expect(out[0]!.confirmations).toHaveLength(0); // базовый тип spring — в setup_type, confirmations без доп. конфлюенсов
  });

  it('UTAD: фитиль выше верха + закрытие внутрь → short-зона from_range, extreme=high', () => {
    const d = ranged();
    const out = d.check(m(340, 100, 101, 99.9, 99)); // high 101>100.3, close 99<100.3
    expect(out).toHaveLength(1);
    expect(out[0]!.direction).toBe('short');
    expect(out[0]!.extreme.eq(101)).toBe(true);
    expect(out[0]!.top.eq(101)).toBe(true);
    expect(out[0]!.bottom.eq(Big('100.3'))).toBe(true);
    expect(out[0]!.setup_type).toBe('utad');
    expect(out[0]!.confirmations).toHaveLength(0); // базовый тип utad — в setup_type, confirmations без доп. конфлюенсов
  });

  it('пробой телом за границу → боковик сломан, зон нет', () => {
    const d = ranged();
    const out = d.check(m(340, 100, 102, 100, 101)); // close 101 > top 100.3 (тело за границей)
    expect(out).toHaveLength(0);
    expect(d.active_range()).toBeNull();
  });

  it('повторный свип той же границы без нового касания не триггерит', () => {
    const d = ranged();
    d.check(m(340, 91, 92, 89.5, 91));       // Spring 1 → зона
    const out2 = d.check(m(400, 91, 92, 89.4, 91)); // снова свип низа
    expect(out2).toHaveLength(0);
  });

  it('enabled:false → детектор отключён, зон нет даже при валидном Spring', () => {
    const d = new RangeDetector({ ...P, enabled: false });
    d.add_swing(sw('high', 100, 100));
    d.add_swing(sw('low', 90, 160));
    d.add_swing(sw('high', 100.3, 220));
    d.add_swing(sw('low', 90.2, 280));
    const out = d.check(m(340, 91, 92, 89.5, 91)); // валидный Spring
    expect(out).toHaveLength(0);
  });
});
