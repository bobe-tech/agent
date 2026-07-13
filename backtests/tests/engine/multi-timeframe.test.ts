import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { MultiTimeframe } from '../../engine/multi-timeframe.js';
import type { SmcCandle } from '../../../core/domain/smc/market/types.js';

const m = (ts: number, o: number, h: number, l: number, c: number, v = 1): SmcCandle =>
  ({ ts, o: Big(o), h: Big(h), l: Big(l), c: Big(c), v: Big(v) });

describe('MultiTimeframe', () => {
  it('ведёт 15м и 1ч синхронно и сообщает закрытие каждого ТФ', () => {
    const mtf = new MultiTimeframe([900, 3600]);
    mtf.push(m(0, 1, 1, 1, 1));
    // минута на границе 15м (ts=900), но ещё внутри первого часа
    const at900 = mtf.push(m(900, 2, 2, 2, 2));
    expect(at900.get(900)!.closed).toBe(true);   // 15м-бар закрылся
    expect(at900.get(3600)!.closed).toBe(false);  // час ещё формируется
    // минута на границе часа (ts=3600)
    const at3600 = mtf.push(m(3600, 3, 3, 3, 3));
    expect(at3600.get(900)!.closed).toBe(true);
    expect(at3600.get(3600)!.closed).toBe(true);  // час закрылся
  });

  it('возвращает по builder на каждый заданный период', () => {
    const mtf = new MultiTimeframe([300, 900, 3600, 14400]);
    const out = mtf.push(m(0, 1, 1, 1, 1));
    expect([...out.keys()].sort((a, b) => a - b)).toEqual([300, 900, 3600, 14400]);
  });
});
