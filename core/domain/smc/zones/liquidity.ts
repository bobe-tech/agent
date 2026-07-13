import type { SmcCandle } from '../market/types.js';
import type { Swing } from '../structure/types.js';
import type { LiquidityLevel, LiquidityParams, SweepEvent } from './types.js';

// Строит уровни ликвидности из подтверждённых свингов, сливает близкие в EQH/EQL,
// детектит снятие уровней (свип) — check_sweeps добавляется в Task 2.
export class LiquidityTracker {
  private readonly highs: LiquidityLevel[] = [];
  private readonly lows: LiquidityLevel[] = [];

  constructor(private readonly params: LiquidityParams) {}

  // Подать подтверждённый свинг (когда StructureTracker вернул его на этом баре).
  add_swing(swing: Swing): void {
    const list = swing.kind === 'high' ? this.highs : this.lows;
    const tol = this.params.eqh_tolerance;
    for (const lvl of list) {
      if (lvl.swept) continue;
      if (swing.price.minus(lvl.price).abs().div(lvl.price).lte(tol)) {
        lvl.swing_count += 1;
        lvl.equal = lvl.swing_count >= 2;
        lvl.ts_last = swing.ts;
        lvl.price = swing.kind === 'high'
          ? (lvl.price.gt(swing.price) ? lvl.price : swing.price)
          : (lvl.price.lt(swing.price) ? lvl.price : swing.price);
        this.trim(list);
        return;
      }
    }
    list.push({
      kind: swing.kind, price: swing.price, ts_first: swing.ts, ts_last: swing.ts,
      swing_count: 1, equal: false, swept: false, swept_ts: null,
    });
    this.trim(list);
  }

  // Активные + недавние уровни (по возрастанию появления). Для отладки/golden.
  levels(): LiquidityLevel[] {
    return [...this.highs, ...this.lows].map((l) => ({ ...l }));
  }

  // Пометить несмятые уровни, пробитые фитилём текущего бара, и вернуть свипы этого бара.
  check_sweeps(bar: SmcCandle): SweepEvent[] {
    const events: SweepEvent[] = [];
    for (const list of [this.highs, this.lows]) {
      for (const lvl of list) {
        if (lvl.swept) continue;
        const hit = lvl.kind === 'high' ? bar.h.gt(lvl.price) : bar.l.lt(lvl.price);
        if (hit) {
          lvl.swept = true;
          lvl.swept_ts = bar.ts;
          events.push({ level: { ...lvl }, ts: bar.ts, bar });
        }
      }
    }
    return events;
  }

  // Держим последние liquidity_lookback уровней по типу.
  private trim(list: LiquidityLevel[]): void {
    while (list.length > this.params.liquidity_lookback) list.shift();
  }
}
