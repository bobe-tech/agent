import type { Strategy } from '../domain/strategy/types.js';

// Окно H1-истории, подаваемое стратегии на тик — ЕДИНЫЙ источник истины для live (core/cli/tick.ts)
// и бэктеста (backtests/engine/run-backtest.ts). Критично, чтобы бэктест видел РОВНО ту же глубину
// истории, что и боевой раннер: иначе индикаторы со сглаживанием Уайлдера (ATR/ADX/CRSI) и особенно
// дневной ATR-14 (ресемпл из H1) считаются по разной истории → решения расходятся.
//
// Дневной ATR-14 требует ≥15 закрытых суток (~360 H1-баров), CRSI rank_period — ещё запас. Берём максимум
// из required_history стратегии и 720 (≈30 суток H1), чтобы ADD на avg2 точно сработал.
export function history_limit(strategy: Strategy): number {
  return Math.max(strategy.required_history, 720);
}
