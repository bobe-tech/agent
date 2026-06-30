import { describe, it, expect } from 'vitest';
import { H1Builder } from '../../engine/h1-builder.js';
import type { Candle } from '../../../core/domain/market/types.js';

const m = (ts: number, o: number, h: number, l: number, c: number, v = 1): Candle => ({ ts, o, h, l, c, v });

describe('H1Builder', () => {
  it('собирает один час из минуток (o первой, h/l экстремумы, c последней, v сумма)', () => {
    const b = new H1Builder();
    b.push(m(3600, 10, 12, 9, 11));        // начало часа 1 (ts=3600)
    b.push(m(3660, 11, 15, 8, 14));
    const bars = b.push(m(3720, 14, 14, 13, 13));
    expect(bars).toHaveLength(1);
    expect(bars[0]).toEqual({ ts: 3600, o: 10, h: 15, l: 8, c: 13, v: 3 });
  });

  it('закрывает предыдущий час при переходе в новый и стартует формирующийся', () => {
    const b = new H1Builder();
    b.push(m(3600, 10, 12, 9, 11));
    b.push(m(3660, 11, 15, 8, 14));
    const bars = b.push(m(7200, 14, 16, 14, 15));  // час 2 (ts=7200)
    expect(bars).toHaveLength(2);
    expect(bars[0]).toEqual({ ts: 3600, o: 10, h: 15, l: 8, c: 14, v: 2 }); // закрыт
    expect(bars[1]).toEqual({ ts: 7200, o: 14, h: 16, l: 14, c: 15, v: 1 }); // формирующийся
  });

  it('ts H1-бара выравнивается на начало часа независимо от смещения минуты', () => {
    const b = new H1Builder();
    const bars = b.push(m(3661, 10, 10, 10, 10)); // 01:01 → час начинается в 3600
    expect(bars[0]!.ts).toBe(3600);
  });
});
