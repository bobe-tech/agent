import type { CrsiSample } from './types.js';

// Минимум живого CRSI среди сохранённых отсчётов за окно window_hours (как в исходной стратегии:
// MIN(crsi) из журнала тиков). Текущий тик сюда не входит — его отсчёт добавляется раннером после решения.
export function crsi_min_from_samples(samples: CrsiSample[], now_sec: number, window_hours: number): number | null {
  const from = now_sec - window_hours * 3600;
  let min: number | null = null;
  for (const s of samples) {
    if (s.ts < from) continue;
    if (!Number.isFinite(s.crsi)) continue;
    min = min == null ? s.crsi : Math.min(min, s.crsi);
  }
  return min;
}
