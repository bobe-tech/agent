import type { SmcCandle } from '../../core/domain/smc/market/types.js';
import { TimeframeBuilder, type BuilderPush } from './timeframe-builder.js';

// Держит несколько TimeframeBuilder и прогоняет каждую минуту через все.
// Ключ результата — period_sec. Позволяет стратегии видеть 15м и 1ч одновременно.
export class MultiTimeframe {
  private readonly builders = new Map<number, TimeframeBuilder>();

  constructor(periods_sec: number[]) {
    for (const p of periods_sec) this.builders.set(p, new TimeframeBuilder(p));
  }

  push(minute: SmcCandle): Map<number, BuilderPush> {
    const out = new Map<number, BuilderPush>();
    for (const [p, b] of this.builders) out.set(p, b.push(minute));
    return out;
  }
}
