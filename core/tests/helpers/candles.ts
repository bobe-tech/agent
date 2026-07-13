import type { Candle } from '../../domain/market/types.js';

// Хелпер: серия H1-баров с заданными close (high=c+1, low=c-1).
export function candles(closes: number[], base = 1_700_000_000): Candle[] {
  return closes.map((c, i) => ({ ts: base + i * 3600, o: c, h: c + 1, l: c - 1, c, v: 1 }));
}

// Длинная история (≥15 полных дней → есть dv; ≥rank_period → есть CRSI):
// пила вокруг 100, затем провал в хвосте с отскоком на последнем баре,
// что одновременно даёт просадку от high_24h и CRSI-кроссинг вверх
// (crsi_min < crsi_buy ≤ crsi).
export function long_series(dip_tail: number[]): number[] {
  const closes: number[] = [];
  for (let i = 0; i < 400; i++) closes.push(100 + (i % 2 === 0 ? 0 : 0.5));
  for (let i = 0; i < 14; i++) closes.push(100 + (i % 2 === 0 ? 0 : 0.4));
  closes.push(...dip_tail);
  return closes;
}

// «Молодая» пара: ~200 H1-баров (≈8.3 дня) — хватает на hv/crsi/adx_mult,
// но дневной ATR-14 требует ≥15 закрытых дней → dv==null. В хвосте — провал,
// чтобы просадка от high_24h и условия входа были выполнены (для проверки dv-гейта).
export function young_series(dip_tail: number[]): number[] {
  const closes: number[] = [];
  for (let i = 0; i < 194; i++) closes.push(100 + (i % 2 === 0 ? 0 : 0.5));
  closes.push(...dip_tail);
  return closes;
}

// Хвост умеренного провала: live_close=89.5, hv≈2.79, dv≈2.49, текущий live crsi≈70.7 (≥ crsi_buy).
// Кроссинг теперь задаётся явно через crsi_samples (низкий сохранённый отсчёт), а не из compute_features.
export const shallow_dip = [98, 96, 93, 90, 88, 89.5];
// Хвост глубокого провала: live_close=70, hv≈5.48, dv≈2.49, текущий live crsi≈66.7 (≥ crsi_buy).
export const deep_dip = [95, 90, 83, 75, 68, 70];

// Длинная РАСТУЩАЯ серия (дрейф вверх → MA200 растёт) с провалом-отскоком в хвосте.
// Для теста фильтра режима по наклону MA: наклон положительный → вход разрешён.
export function rising_series(): number[] {
  const closes: number[] = [];
  for (let i = 0; i < 414; i++) closes.push(80 + i * 0.1 + (i % 2 === 0 ? 0 : 0.3));
  const base = closes[closes.length - 1]!; // ≈121
  closes.push(base - 3, base - 6, base - 8, base - 10, base - 4); // провал и отскок (форм. бар)
  return closes;
}

// Длинная ПАДАЮЩАЯ серия (дрейф вниз → MA200 падает) с провалом-отскоком в хвосте.
// Для теста фильтра режима по наклону MA: наклон отрицательный → вход подавлен.
export function falling_series(): number[] {
  const closes: number[] = [];
  for (let i = 0; i < 414; i++) closes.push(120 - i * 0.1 + (i % 2 === 0 ? 0 : 0.3));
  const base = closes[closes.length - 1]!; // ≈79
  closes.push(base - 3, base - 6, base - 8, base - 10, base - 4);
  return closes;
}
