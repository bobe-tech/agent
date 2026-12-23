import type { Dec } from '../decimal.js';
import type { SmcCandle } from '../market/types.js';
import type { OrderBlock, OrderBlockParams, SweepEvent, ObDirection } from './types.js';

interface IndexedBar { bar: SmcCandle; index: number; }

interface Pending {
  direction: ObDirection;  // short = после свипа high, long = после свипа low
  level_price: Dec;
  sweep_ts: number;
  extreme: Dec;            // бегущий экстремум: макс high (short) / мин low (long) с момента свипа
  extreme_index: number;
  bars_since: number;      // баров прошло с момента последней вершины экстремума
  swept_equal: boolean;    // снятый уровень был EQH/EQL (кластер) — для тега значимой ликвидности
}

// Детектор ордерблоков: после свипа ликвидности ждёт импульс в обратную сторону и фиксирует
// зону = последняя противоположная свеча перед импульсом. ОБ создаётся только после свипа.
export class OrderBlockDetector {
  private readonly buf: IndexedBar[] = [];
  private count = 0;
  private pending: Pending[] = [];
  private readonly buf_max: number;

  constructor(private readonly params: OrderBlockParams) {
    this.buf_max = params.impulse_max_bars + 30; // хватает, чтобы найти свечу-ОБ у экстремума
  }

  // Подать закрытый бар и свипы, случившиеся на этом баре (из LiquidityTracker.check_sweeps).
  push_closed_bar(bar: SmcCandle, sweeps: SweepEvent[]): OrderBlock[] {
    if (!this.params.enabled) return [];
    const index = this.count++;
    this.buf.push({ bar, index });
    if (this.buf.length > this.buf_max) this.buf.shift();

    // обновить бегущий экстремум и возраст существующих ожиданий.
    // Окно impulse_max_bars отсчитывается от НОВОЙ локальной вершины (спека C.2):
    // при обновлении экстремума сбрасываем bars_since в 0, иначе увеличиваем.
    for (const p of this.pending) {
      const new_extreme = p.direction === 'short' ? bar.h.gt(p.extreme) : bar.l.lt(p.extreme);
      if (new_extreme) {
        p.extreme = p.direction === 'short' ? bar.h : bar.l;
        p.extreme_index = index;
        p.bars_since = 0; // окно импульса отсчитывается от НОВОЙ вершины (спека C.2)
      } else {
        p.bars_since += 1;
      }
    }

    // зарегистрировать новые свипы как ожидания импульса
    for (const s of sweeps) {
      // фильтр значимой ликвидности (курс: ОБ от значимого уровня)
      if (s.level.swing_count < this.params.min_swept_swing_count) continue;
      const direction: ObDirection = s.level.kind === 'high' ? 'short' : 'long';
      this.pending.push({
        direction, level_price: s.level.price, sweep_ts: s.ts,
        extreme: direction === 'short' ? bar.h : bar.l, extreme_index: index, bars_since: 0,
        swept_equal: s.level.equal,
      });
    }

    // проверить подтверждение импульса / истечение окна
    const created: OrderBlock[] = [];
    const still: Pending[] = [];
    for (const p of this.pending) {
      const disp = p.direction === 'short'
        ? p.extreme.minus(bar.l).div(p.extreme)
        : bar.h.minus(p.extreme).div(p.extreme);
      if (disp.gte(this.params.impulse_min_pct)) {
        const ob = this.build_ob(p, bar, disp);
        if (ob) created.push(ob);
        // подтверждён → снимаем ожидание
      } else if (p.bars_since >= this.params.impulse_max_bars) {
        // окно истекло без импульса → снимаем
      } else {
        still.push(p);
      }
    }
    this.pending = still;
    return created;
  }

  // Построить ОБ: последняя противоположная свеча с индексом ≤ extreme_index.
  private build_ob(p: Pending, bar: SmcCandle, disp: Dec): OrderBlock | null {
    const want_bullish = p.direction === 'short'; // перед падением — последняя растущая свеча
    let ob_bar: SmcCandle | null = null;
    for (let i = this.buf.length - 1; i >= 0; i--) {
      const b = this.buf[i]!;
      if (b.index > p.extreme_index) continue;
      const bullish = b.bar.c.gte(b.bar.o);
      if (want_bullish ? bullish : !bullish) { ob_bar = b.bar; break; }
    }
    if (!ob_bar) return null; // подходящей свечи в буфере нет

    let top: Dec;
    let bottom: Dec;
    if (this.params.ob_zone_mode === 'level_to_extreme') {
      top = p.direction === 'short' ? p.extreme : p.level_price;
      bottom = p.direction === 'short' ? p.level_price : p.extreme;
    } else {
      top = ob_bar.h;
      bottom = ob_bar.l;
    }
    if (top.minus(bottom).div(bottom).gt(this.params.ob_max_pct)) return null; // слишком большой ОБ

    const confirmations: string[] = p.swept_equal ? ['significant_liquidity'] : [];

    return {
      direction: p.direction, top, bottom, ob_bar_ts: ob_bar.ts,
      swept_level_price: p.level_price, sweep_ts: p.sweep_ts,
      impulse_pct: disp, created_ts: bar.ts,
      extreme: p.extreme, // бегущий экстремум ожидания = экстремум свипа/импульса
      from_range: false,  // обычный ОБ — не из боковика (границы боковика ставит RangeDetector)
      setup_type: 'order_block',
      // confirmations — только доп. конфлюенсы поверх базового сетапа (тип сетапа — в setup_type)
      confirmations,
    };
  }
}
