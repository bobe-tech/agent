// Свеча: ts — Unix-секунды UTC = время ОТКРЫТИЯ бара.
export interface Candle {
  ts: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

// Котировка биржи: цена покупки (ask) и продажи (bid).
export interface Quote {
  bid: number;
  ask: number;
}

// Сохранённый отсчёт живого CRSI на тике (для crsi_min по окну, как в исходной стратегии).
export interface CrsiSample {
  ts: number;   // Unix-секунды UTC момента тика
  crsi: number; // живой CRSI (с учётом формирующейся свечи) на этот момент
}

// Снимок признаков стратегии (для журнала и решения).
export interface Features {
  close: number | null;       // закрытие последнего ЗАКРЫТОГО бара (контекст)
  live_close: number | null;  // текущая цена = закрытие последнего бара в наборе
  high_24h: number | null;    // максимум за окно входа
  hv: number | null;          // часовая волатильность (ATR-14%)
  dv: number | null;          // дневная волатильность (ATR-14% на дневных барах)
  adx: number | null;
  adx_mult: number | null;
  crsi: number | null;        // Connors RSI (текущее значение)
  crsi_min: number | null;    // минимум CRSI по окну crsi_window_hours
  crsi_window_hours: number;
}
