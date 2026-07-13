import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { LiquidityTracker } from '../../../../domain/smc/zones/liquidity.js';
import type { LiquidityParams } from '../../../../domain/smc/zones/types.js';
import type { Swing } from '../../../../domain/smc/structure/types.js';
import type { SmcCandle } from '../../../../domain/smc/market/types.js';

const P: LiquidityParams = { eqh_tolerance: Big('0.0015'), liquidity_lookback: 10 };
const sw = (kind: 'high' | 'low', price: number, ts: number): Swing => ({ kind, label: null, price: Big(price), bar_index: 0, ts });
const m = (ts: number, o: number, h: number, l: number, c: number, v = 1): SmcCandle => ({ ts, o: Big(o), h: Big(h), l: Big(l), c: Big(c), v: Big(v) });

describe('LiquidityTracker — свип', () => {
  it('бар с high выше уровня снимает уровень high (по фитилю)', () => {
    const t = new LiquidityTracker(P);
    t.add_swing(sw('high', 2000, 100));
    // фитиль выше 2000, тело ниже — по фитилю всё равно снятие
    const ev = t.check_sweeps(m(200, 1990, 2001, 1985, 1990));
    expect(ev).toHaveLength(1);
    expect(ev[0]!.level.price.eq(2000)).toBe(true);
    expect(ev[0]!.ts).toBe(200);
    expect(t.levels().find((l) => l.kind === 'high')!.swept).toBe(true);
  });

  it('бар ниже уровня high не снимает его', () => {
    const t = new LiquidityTracker(P);
    t.add_swing(sw('high', 2000, 100));
    expect(t.check_sweeps(m(200, 1990, 1999, 1980, 1985))).toHaveLength(0);
    expect(t.levels().find((l) => l.kind === 'high')!.swept).toBe(false);
  });

  it('бар с low ниже уровня low снимает уровень low', () => {
    const t = new LiquidityTracker(P);
    t.add_swing(sw('low', 1000, 100));
    const ev = t.check_sweeps(m(200, 1005, 1006, 999, 1004));
    expect(ev).toHaveLength(1);
    expect(ev[0]!.level.price.eq(1000)).toBe(true);
  });

  it('снятый уровень не снимается повторно', () => {
    const t = new LiquidityTracker(P);
    t.add_swing(sw('high', 2000, 100));
    t.check_sweeps(m(200, 1990, 2001, 1985, 1990)); // снят
    expect(t.check_sweeps(m(260, 1995, 2005, 1990, 2000))).toHaveLength(0); // повторно нет
  });
});
