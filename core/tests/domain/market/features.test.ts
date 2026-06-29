import { describe, it, expect } from 'vitest';
import { compute_features } from '../../../domain/market/features.js';
import { candles } from '../../helpers/candles.js';

describe('compute_features', () => {
  it('anti-repaint: последний бар не закрыт → live_close из него, close из предыдущего', () => {
    const bars = candles([10, 11, 12]);
    const last = bars[bars.length - 1]!;
    // now чуть позже открытия последнего бара, но до его закрытия
    const f = compute_features(bars, { now_sec: last.ts + 60, period: 3600 });
    expect(f.live_close).toBe(12);
    expect(f.close).toBe(11);
  });

  it('high_24h — максимум high по окну', () => {
    const bars = candles([10, 20, 15]);
    const last = bars[bars.length - 1]!;
    // Окно покрывает 3 имеющихся бара (hh возвращает null при нехватке баров, как в портированной математике).
    const f = compute_features(bars, { now_sec: last.ts + 60, period: 3600, high_window_hours: 3 });
    expect(f.high_24h).toBe(21); // high = c+1 от бара с close=20
  });

  it('недостаток истории → индикаторы null, crsi_window_hours прокинут', () => {
    const bars = candles([10, 11]);
    const last = bars[bars.length - 1]!;
    const f = compute_features(bars, { now_sec: last.ts + 60, period: 3600, crsi_window_hours: 3 });
    expect(f.hv).toBeNull();
    expect(f.crsi_window_hours).toBe(3);
  });

  it('crsi_min не пересчитывается по барам — всегда null (заполняется стратегией)', () => {
    const bars = candles([10, 11, 12]);
    const last = bars[bars.length - 1]!;
    const f = compute_features(bars, { now_sec: last.ts + 60, period: 3600, crsi_window_hours: 3 });
    expect(f.crsi_min).toBeNull();
  });
});
