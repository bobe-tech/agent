import { describe, it, expect } from 'vitest';
import { load_candles_csv } from '../../io/csv-loader.js';

describe('load_candles_csv', () => {
  it('парсит klines в секундах, сортирует и дедупит по ts', () => {
    const csv = [
      '1700000000,2000,2010,1990,2005,12',
      '1700000060,2005,2020,2000,2018,8',
      '1700000000,2000,2010,1990,2005,12', // дубль ts
    ].join('\n');
    const { candles, gaps } = load_candles_csv(csv);
    expect(candles).toHaveLength(2);
    expect(candles[0]).toEqual({ ts: 1700000000, o: 2000, h: 2010, l: 1990, c: 2005, v: 12 });
    expect(candles[1]!.ts).toBe(1700000060);
    expect(gaps).toBe(0);
  });

  it('нормализует open_time из миллисекунд в секунды', () => {
    const csv = '1700000000000,2000,2010,1990,2005,12';
    const { candles } = load_candles_csv(csv);
    expect(candles[0]!.ts).toBe(1700000000);
  });

  it('пропускает строку-заголовок и считает пропуски минут', () => {
    const csv = [
      'open_time,open,high,low,close,volume',
      '1700000000,2000,2010,1990,2005,1',
      '1700000180,2005,2020,2000,2018,1', // пропущены 2 минуты (60,120)
    ].join('\n');
    const { candles, gaps } = load_candles_csv(csv);
    expect(candles).toHaveLength(2);
    expect(gaps).toBe(2);
  });

  it('фильтрует по окну from/to (Unix-секунды, включительно)', () => {
    const csv = [
      '1700000000,1,1,1,1,1',
      '1700000060,1,1,1,1,1',
      '1700000120,1,1,1,1,1',
    ].join('\n');
    const { candles } = load_candles_csv(csv, { from: 1700000060, to: 1700000060 });
    expect(candles.map((c) => c.ts)).toEqual([1700000060]);
  });
});
