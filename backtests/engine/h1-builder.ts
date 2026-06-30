import type { Candle } from '../../core/domain/market/types.js';

const HOUR = 3600;
const hour_start = (ts: number): number => Math.floor(ts / HOUR) * HOUR;

// Сворачивает поток минутных свечей в H1-бары. Внутренний массив bars: последний элемент —
// формирующийся (текущий) час, остальные — закрытые. push возвращает ЭТОТ ЖЕ массив (без копий)
// ради O(1) на тик; вызывающий обязан только читать его.
export class H1Builder {
  private readonly bars: Candle[] = [];

  push(minute: Candle): Candle[] {
    const h = hour_start(minute.ts);
    const forming = this.bars[this.bars.length - 1];
    if (!forming || forming.ts !== h) {
      // Новый час: предыдущий формирующийся уже зафиксирован как последний закрытый.
      this.bars.push({ ts: h, o: minute.o, h: minute.h, l: minute.l, c: minute.c, v: minute.v });
    } else {
      // Тот же час: обновляем формирующийся бар на месте.
      forming.h = Math.max(forming.h, minute.h);
      forming.l = Math.min(forming.l, minute.l);
      forming.c = minute.c;
      forming.v += minute.v;
    }
    return this.bars;
  }
}
