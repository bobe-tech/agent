import { describe, it, expect } from 'vitest';
import { crsi_min_from_samples } from '../../../domain/market/crsi-min.js';

describe('crsi_min_from_samples', () => {
  it('берёт минимум среди отсчётов в окне', () => {
    const now = 1_000_000;
    const samples = [
      { ts: now - 2 * 3600, crsi: 40 },
      { ts: now - 1 * 3600, crsi: 15 }, // самый низкий в окне 3ч
      { ts: now - 0.5 * 3600, crsi: 25 },
    ];
    expect(crsi_min_from_samples(samples, now, 3)).toBe(15);
  });
  it('игнорирует отсчёты вне окна', () => {
    const now = 1_000_000;
    const samples = [
      { ts: now - 5 * 3600, crsi: 10 }, // вне окна 3ч
      { ts: now - 1 * 3600, crsi: 30 },
    ];
    expect(crsi_min_from_samples(samples, now, 3)).toBe(30);
  });
  it('null при отсутствии отсчётов в окне', () => {
    expect(crsi_min_from_samples([], 1000, 3)).toBeNull();
    expect(crsi_min_from_samples([{ ts: 0, crsi: 5 }], 1_000_000, 3)).toBeNull();
  });
});
