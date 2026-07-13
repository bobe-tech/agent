import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { position_size_base } from '../../../domain/smc/sizing.js';

describe('position_size_base', () => {
  it('размер таков, что убыток на стопе = risk_pct * equity', () => {
    // equity 10000, risk 1% → 100 USDT; entry 100, stop 96 → stop_dist 4 → size 25
    const size = position_size_base(Big(10000), Big(100), Big(96), { risk_pct: Big('0.01') });
    expect(size.eq(25)).toBe(true);
    expect(size.times(4).eq(100)).toBe(true); // убыток на стопе = 1% equity
  });

  it('узкий стоп срабатывает маржинальный кап (notional ≤ equity), риск < 1%', () => {
    // entry 100, stop 99.9 → stop_dist 0.1 → size 1000, notional 100000 > 10000 → cap size = 100
    const size = position_size_base(Big(10000), Big(100), Big('99.9'), { risk_pct: Big('0.01') });
    expect(size.eq(100)).toBe(true); // 10000 / 100
    expect(size.times(100).eq(10000)).toBe(true); // notional = equity (плечо 1:1)
  });

  it('нулевое расстояние до стопа → размер 0', () => {
    expect(position_size_base(Big(10000), Big(100), Big(100), { risk_pct: Big('0.01') }).eq(0)).toBe(true);
  });

  it('SHORT-стоп выше входа считается по модулю расстояния', () => {
    // entry 100, stop 104 → stop_dist 4 → size 25
    expect(position_size_base(Big(10000), Big(100), Big(104), { risk_pct: Big('0.01') }).eq(25)).toBe(true);
  });
});
