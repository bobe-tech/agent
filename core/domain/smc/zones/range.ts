import Big from 'big.js';
import type { SmcCandle } from '../market/types.js';
import type { Swing } from '../structure/types.js';
import type { Range, RangeParams, OrderBlock } from './types.js';

interface Pt { price: Big; ts: number; }

// Детектор боковика из кластеров свингов + Spring/UTAD (ложный пробой границы + возврат).
// Spring/UTAD эмитятся как OrderBlock с from_range=true → переиспользуют стейт-машину стратегии.
export class RangeDetector {
  private readonly highs: Pt[] = [];
  private readonly lows: Pt[] = [];
  private range: Range | null = null;
  private top_triggered = false;
  private bottom_triggered = false;

  constructor(private readonly params: RangeParams) {}

  add_swing(swing: Swing): void {
    const list = swing.kind === 'high' ? this.highs : this.lows;
    list.push({ price: swing.price, ts: swing.ts });
    while (list.length > this.params.swing_lookback) list.shift();
    this.recompute();
  }

  active_range(): Range | null {
    return this.range ? { ...this.range } : null;
  }

  // На закрытом баре: инвалидация боковика телом; иначе — Spring/UTAD-зоны.
  check(bar: SmcCandle): OrderBlock[] {
    const out: OrderBlock[] = [];
    if (!this.params.enabled) return out;
    if (!this.range) return out;
    if (bar.c.gt(this.range.top) || bar.c.lt(this.range.bottom)) {
      this.range = null; this.top_triggered = false; this.bottom_triggered = false;
      return out;
    }
    if (!this.bottom_triggered && bar.l.lt(this.range.bottom) && bar.c.gt(this.range.bottom)) {
      out.push(this.zone('long', bar.l, this.range.bottom, bar.l, this.range.bottom, bar.ts));
      this.bottom_triggered = true;
    }
    if (!this.top_triggered && bar.h.gt(this.range.top) && bar.c.lt(this.range.top)) {
      out.push(this.zone('short', this.range.top, bar.h, bar.h, this.range.top, bar.ts));
      this.top_triggered = true;
    }
    return out;
  }

  private zone(direction: 'long' | 'short', bottom: Big, top: Big, extreme: Big, swept: Big, ts: number): OrderBlock {
    return {
      direction, top, bottom, ob_bar_ts: ts, swept_level_price: swept,
      sweep_ts: ts, impulse_pct: Big(0), created_ts: ts, extreme, from_range: true,
      setup_type: direction === 'long' ? 'spring' : 'utad',
      // confirmations — только доп. конфлюенсы поверх базового сетапа (тип сетапа — в setup_type)
      confirmations: [],
    };
  }

  // Самый свежий кластер ≥min_touches близких (в пределах range_tolerance) цен; extreme = max/min кластера.
  private cluster(list: Pt[], pick: 'max' | 'min'): { price: Big; touches: number; ts: number } | null {
    if (list.length < this.params.min_touches) return null;
    const anchor = list[list.length - 1]!;
    const members = list.filter((s) => s.price.minus(anchor.price).abs().div(anchor.price).lte(this.params.range_tolerance));
    if (members.length < this.params.min_touches) return null;
    let price = members[0]!.price;
    let ts = members[0]!.ts;
    for (const s of members) {
      if (pick === 'max' ? s.price.gt(price) : s.price.lt(price)) price = s.price;
      if (s.ts < ts) ts = s.ts;
    }
    return { price, touches: members.length, ts };
  }

  private recompute(): void {
    const top = this.cluster(this.highs, 'max');
    const bottom = this.cluster(this.lows, 'min');
    if (top && bottom && top.price.gt(bottom.price)) {
      const changed = !this.range || !this.range.top.eq(top.price) || !this.range.bottom.eq(bottom.price);
      this.range = { top: top.price, bottom: bottom.price, top_touches: top.touches, bottom_touches: bottom.touches, ts_start: Math.min(top.ts, bottom.ts) };
      if (changed) { this.top_triggered = false; this.bottom_triggered = false; }
    } else {
      this.range = null;
    }
  }
}
