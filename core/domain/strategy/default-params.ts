import type { NoStopDcaParams } from './no-stop-dca.js';

// Дефолтные параметры стратегии no-stop-dca (paper-trading) — ЕДИНЫЙ источник истины.
// Используются и live (core/cli/tick.ts, когда конфиг ещё не загружен из БД, и как fallback
// в params_from_config), и бэктестом (backtests/cli/backtest.ts) — чтобы значения НЕ дрейфовали
// между путями. main()/CLI перетирают их активной версией из таблицы params или файлом --params.
// Чистый модуль без побочных эффектов: импортирует только тип (стирается в рантайме).
export const DEFAULT_NO_STOP_DCA_PARAMS: NoStopDcaParams = {
  side_mode: 'long',
  sizes_usd: [20, 30, 50],
  max_adds: 2,
  adx_mult_threshold: 30,
  adx_mult_lo: 1,
  adx_mult_hi: 1.3,
  avg2_atr_mult: 3,
  crsi_buy: 20,
  crsi_window_hours: 3,
  high_window_hours: 24,
  crsi_rsi_period: 3,
  crsi_streak_period: 2,
  crsi_rank_period: 100,
};
