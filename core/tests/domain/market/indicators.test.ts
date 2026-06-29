import { describe, it, expect } from 'vitest';
import {
  sma,
  sma_prev,
  hh,
  ll,
  rsi_values,
  streak_series,
  percent_rank,
  connors_rsi,
  wilder_atr,
  adx,
  adx_mult,
} from '../../../domain/market/indicators.js';
import type { Candle } from '../../../domain/market/types.js';

// Простой бар из close с опциональными high/low (ts/o/v заполнены для типа Candle).
const bar = (c: number, h = c, l = c): Candle => ({ ts: 0, o: c, h, l, c, v: 0 });

// Линейный ряд из 60 баров: { ts:i, o:100+i, h:102+i, l:99+i, c:101+i, v:1 }.
const linear_bars: Candle[] = Array.from({ length: 60 }, (_, i) => ({
  ts: i,
  o: 100 + i,
  h: 102 + i,
  l: 99 + i,
  c: 101 + i,
  v: 1,
}));

describe('indicators — базовое поведение', () => {
  it('sma считает среднее по последним n барам', () => {
    expect(sma([bar(1), bar(2), bar(3)], 2)).toBe(2.5);
    expect(sma([bar(1)], 2)).toBeNull();
  });

  it('hh — максимум high по последним n', () => {
    expect(hh([bar(1, 5), bar(2, 3)], 2)).toBe(5);
  });

  it('ll — минимум low по последним n', () => {
    expect(ll([bar(1, 1, 4), bar(2, 2, 3)], 2)).toBe(3);
  });

  it('rsi_values возвращает 100 при отсутствии падений', () => {
    expect(rsi_values([1, 2, 3, 4, 5], 2)).toBe(100);
    expect(rsi_values([1], 2)).toBeNull();
  });

  it('connors_rsi возвращает null при недостатке данных', () => {
    expect(connors_rsi([1, 2, 3], { rsi_period: 3, streak_period: 2, rank_period: 100 })).toBeNull();
  });

  it('wilder_atr даёт atr_pct относительно последнего close', () => {
    const bars = Array.from({ length: 20 }, (_, i) => bar(100 + i, 100 + i + 1, 100 + i - 1));
    const r = wilder_atr(bars, 14);
    expect(r).not.toBeNull();
    expect(r!.atr_pct).toBeGreaterThan(0);
  });

  it('adx_mult: lo до порога включительно, hi выше', () => {
    expect(adx_mult(30, { threshold: 30, lo: 1, hi: 1.3 })).toBe(1);
    expect(adx_mult(31, { threshold: 30, lo: 1, hi: 1.3 })).toBe(1.3);
    expect(adx_mult(null)).toBeNull();
  });

  it('adx возвращает число при достаточной истории', () => {
    const bars = Array.from({ length: 40 }, (_, i) => bar(100 + (i % 5), 100 + (i % 5) + 2, 100 + (i % 5) - 2));
    expect(typeof adx(bars, 14)).toBe('number');
  });
});

describe('indicators — точечные эталоны (sma/sma_prev/hh/ll/atr) на линейном ряду', () => {
  it('кейс 1: sma(bars, 3) === 159 (последние closes 158,159,160)', () => {
    expect(sma(linear_bars, 3)).toBe(159);
  });

  it('кейс 2: sma_prev(bars,20,3) меньше sma(bars,20) ровно на 3 (линейный ряд +1/бар)', () => {
    const cur = sma(linear_bars, 20)!;
    const prev = sma_prev(linear_bars, 20, 3)!;
    expect(cur - prev).toBeCloseTo(3, 9);
  });

  it('кейс 3: hh — последний high, ll — low за окно из 20 баров', () => {
    expect(hh(linear_bars, 20)).toBe(linear_bars.at(-1)!.h);
    expect(ll(linear_bars, 20)).toBe(linear_bars.at(-20)!.l);
  });

  it('кейс 4: wilder_atr(bars,14) — atr_abs и atr_pct положительны', () => {
    const r = wilder_atr(linear_bars, 14);
    expect(r).not.toBeNull();
    expect(r!.atr_pct).toBeGreaterThan(0);
    expect(r!.atr_abs).toBeGreaterThan(0);
  });

  it('кейс 5: null при нехватке данных (sma/sma_prev/hh/wilder_atr/adx)', () => {
    expect(sma(linear_bars.slice(0, 2), 20)).toBeNull();
    expect(sma_prev(linear_bars.slice(0, 5), 20, 3)).toBeNull();
    expect(hh(linear_bars.slice(0, 2), 20)).toBeNull();
    expect(wilder_atr(linear_bars.slice(0, 2), 14)).toBeNull();
    expect(adx(linear_bars.slice(0, 1), 14)).toBeNull();
  });
});

describe('indicators — ADX тренд и пила', () => {
  it('кейс 6: на трендовой серии adx(...,14) > 25', () => {
    const trend: Candle[] = Array.from({ length: 60 }, (_, i) => ({
      ts: i,
      o: 100 + i,
      h: 101 + i,
      l: 99.5 + i,
      c: 100.8 + i,
      v: 1,
    }));
    expect(adx(trend, 14)!).toBeGreaterThan(25);
  });

  it('кейс 7: на пиле adx(...,14) < 25', () => {
    const chop: Candle[] = Array.from({ length: 60 }, (_, i) => {
      const base = 100 + (i % 2 ? 0.5 : 0);
      return { ts: i, o: base, h: base + 0.6, l: base - 0.6, c: base, v: 1 };
    });
    expect(adx(chop, 14)!).toBeLessThan(25);
  });
});

describe('indicators — streak_series (серии Коннорса)', () => {
  it('кейс 8: [100,101,102,101,101,103] → [0,1,2,-1,0,1]', () => {
    expect(streak_series([100, 101, 102, 101, 101, 103])).toEqual([0, 1, 2, -1, 0, 1]);
  });

  it('кейс 14: плоский ряд → [0,0,0,0]', () => {
    expect(streak_series([100, 100, 100, 100])).toEqual([0, 0, 0, 0]);
  });
});

describe('indicators — rsi_values (эталоны)', () => {
  it('кейс 9: [10,11,12,11] при n=2 ≈ 50', () => {
    expect(rsi_values([10, 11, 12, 11], 2)!).toBeCloseTo(50, 6);
  });

  it('кейс 13: монотонный рост → 100, монотонное падение → 0', () => {
    const up = Array.from({ length: 20 }, (_, i) => 100 + i); // 100..119
    const down = Array.from({ length: 20 }, (_, i) => 100 - i); // 100..81
    expect(rsi_values(up, 5)).toBe(100);
    expect(rsi_values(down, 5)).toBe(0);
  });

  it('кейс 12 (часть): null при нехватке данных', () => {
    expect(rsi_values([1, 2], 14)).toBeNull();
  });
});

describe('indicators — percent_rank (эталоны)', () => {
  it('кейс 10: [1,0.99,-0.98] при lookback=2 === 0', () => {
    expect(percent_rank([1.0, 0.99, -0.98], 2)).toBe(0);
  });

  it('кейс 10: [1,2,5,3] при lookback=3 ≈ (2/3)*100', () => {
    expect(percent_rank([1, 2, 5, 3], 3)!).toBeCloseTo((2 / 3) * 100, 9);
  });

  it('кейс 15: выше всех → 100, ниже всех → 0', () => {
    expect(percent_rank([1, 2, 3, 4, 100], 4)).toBe(100);
    expect(percent_rank([100, 90, 80, 70, 1], 4)).toBe(0);
  });

  it('кейс 12 (часть): null при нехватке данных', () => {
    expect(percent_rank([1, 2], 5)).toBeNull();
  });
});

describe('indicators — connors_rsi (эталоны)', () => {
  it('кейс 11: [100,101,102,101] {2,2,2} ≈ 25', () => {
    expect(
      connors_rsi([100, 101, 102, 101], { rsi_period: 2, streak_period: 2, rank_period: 2 })!,
    ).toBeCloseTo(25, 6);
  });

  it('кейс 12 (часть): null при нехватке данных', () => {
    expect(connors_rsi([100, 101, 102], { rsi_period: 2, streak_period: 2, rank_period: 2 })).toBeNull();
  });

  it('кейс 16: на 60-точечном ряду non-default возвращает значение в [0,100]', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 2) * 5 + i * 0.1);
    const r = connors_rsi(closes, { rsi_period: 2, streak_period: 2, rank_period: 20 });
    expect(r).not.toBeNull();
    expect(r!).toBeGreaterThanOrEqual(0);
    expect(r!).toBeLessThanOrEqual(100);
  });
});

describe('indicators — плоский ряд', () => {
  const flat = (n: number): Candle[] =>
    Array.from({ length: n }, (_, i) => ({ ts: i, o: 50, h: 50, l: 50, c: 50, v: 1 }));

  it('кейс 17: sma/hh/ll на плоском ряду === 50', () => {
    const bars = flat(25);
    expect(sma(bars, 20)).toBe(50);
    expect(hh(bars, 20)).toBe(50);
    expect(ll(bars, 20)).toBe(50);
  });

  it('кейс 18: wilder_atr на плоском ряду → atr_abs===0 && atr_pct===0', () => {
    const r = wilder_atr(flat(30), 14);
    expect(r).not.toBeNull();
    expect(r!.atr_abs).toBe(0);
    expect(r!.atr_pct).toBe(0);
  });
});

describe('indicators — adx_mult границы и дефолты', () => {
  it('кейс 19: границы порога { threshold:30, lo:1, hi:1.3 }', () => {
    const cfg = { threshold: 30, lo: 1, hi: 1.3 };
    expect(adx_mult(10, cfg)).toBe(1);
    expect(adx_mult(30, cfg)).toBe(1);
    expect(adx_mult(30.0001, cfg)).toBe(1.3);
    expect(adx_mult(50, cfg)).toBe(1.3);
  });

  it('кейс 20: дефолты и null/NaN → null', () => {
    expect(adx_mult(40)).toBe(1.3);
    expect(adx_mult(20)).toBe(1);
    expect(adx_mult(null)).toBeNull();
    expect(adx_mult(NaN)).toBeNull();
  });
});
