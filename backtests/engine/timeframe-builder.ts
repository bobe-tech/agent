import type { SmcCandle } from '../../core/domain/smc/market/types.js';

const bar_start = (ts: number, period_sec: number): number => Math.floor(ts / period_sec) * period_sec;

export interface BuilderPush {
  bars: SmcCandle[]; // последний — формирующийся, остальные закрыты (без копии)
  closed: boolean;   // эта минута открыла новый бар → предыдущий только что закрылся
}

// Обобщение H1Builder: сворачивает поток минуток в бары периода period_sec (300/900/3600/14400).
// push за O(1): последний бар обновляется на месте, при переходе границы открывается новый.
// Значения свечей — Big.js (Dec), immutable: поля формирующегося бара переприсваиваем.
export class TimeframeBuilder {
  private readonly bars: SmcCandle[] = [];

  constructor(private readonly period_sec: number) {
    if (!Number.isInteger(period_sec) || period_sec <= 0) {
      throw new Error(`некорректный период ${period_sec}`);
    }
  }

  push(minute: SmcCandle): BuilderPush {
    const start = bar_start(minute.ts, this.period_sec);
    const forming = this.bars[this.bars.length - 1];
    if (!forming || forming.ts !== start) {
      const closed = this.bars.length > 0; // до открытия нового уже был закрытый бар
      // Big immutable — поля минутки безопасно копировать по ссылке.
      this.bars.push({ ts: start, o: minute.o, h: minute.h, l: minute.l, c: minute.c, v: minute.v });
      return { bars: this.bars, closed };
    }
    forming.h = forming.h.gt(minute.h) ? forming.h : minute.h; // максимум
    forming.l = forming.l.lt(minute.l) ? forming.l : minute.l; // минимум
    forming.c = minute.c;
    forming.v = forming.v.plus(minute.v);
    return { bars: this.bars, closed: false };
  }
}
