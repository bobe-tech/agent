import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { LiquidityTracker } from '../../../../domain/smc/zones/liquidity.js';
import type { LiquidityParams } from '../../../../domain/smc/zones/types.js';
import type { Swing } from '../../../../domain/smc/structure/types.js';

const P: LiquidityParams = { eqh_tolerance: Big('0.0015'), liquidity_lookback: 10 };
const sw = (kind: 'high' | 'low', price: number, ts: number): Swing => ({ kind, label: null, price: Big(price), bar_index: 0, ts });

describe('LiquidityTracker — уровни и EQH/EQL', () => {
  it('одиночный свинг создаёт уровень (equal=false, swing_count=1)', () => {
    const t = new LiquidityTracker(P);
    t.add_swing(sw('high', 2000, 100));
    const lv = t.levels();
    expect(lv).toHaveLength(1);
    expect(lv[0]).toMatchObject({ kind: 'high', swing_count: 1, equal: false, swept: false });
    expect(lv[0]!.price.eq(2000)).toBe(true);
  });

  it('две близкие вершины (≤0.15%) сливаются в EQH', () => {
    const t = new LiquidityTracker(P);
    t.add_swing(sw('high', 2000, 100));
    t.add_swing(sw('high', 2002, 200)); // 2002/2000-1 = 0.1% ≤ 0.15%
    const highs = t.levels().filter((l) => l.kind === 'high');
    expect(highs).toHaveLength(1);
    expect(highs[0]).toMatchObject({ equal: true, swing_count: 2, ts_first: 100, ts_last: 200 });
    expect(highs[0]!.price.eq(2002)).toBe(true);
  });

  it('далёкие вершины (>0.15%) — два отдельных уровня', () => {
    const t = new LiquidityTracker(P);
    t.add_swing(sw('high', 2000, 100));
    t.add_swing(sw('high', 2010, 200)); // 0.5% > 0.15%
    expect(t.levels().filter((l) => l.kind === 'high')).toHaveLength(2);
  });

  it('EQL для впадин: price — минимум кластера', () => {
    const t = new LiquidityTracker(P);
    t.add_swing(sw('low', 1000, 100));
    t.add_swing(sw('low', 999, 200)); // 0.1%
    const lows = t.levels().filter((l) => l.kind === 'low');
    expect(lows).toHaveLength(1);
    expect(lows[0]).toMatchObject({ equal: true, swing_count: 2 });
    expect(lows[0]!.price.eq(999)).toBe(true);
  });

  it('вытесняет старые уровни сверх liquidity_lookback (по типу)', () => {
    const t = new LiquidityTracker({ eqh_tolerance: Big('0.0015'), liquidity_lookback: 3 });
    for (let i = 0; i < 5; i++) t.add_swing(sw('high', 2000 + i * 100, i * 10)); // 5 далёких вершин
    expect(t.levels().filter((l) => l.kind === 'high')).toHaveLength(3); // остались последние 3
  });
});
