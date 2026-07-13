import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { load_smc_candles } from '../../io/smc-csv-loader.js';

const TWO_ROWS =
  '1748736000,2528.06000000,2528.53000000,2527.38000000,2528.52000000,232.62090000\n' +
  '1748736060,2528.52000000,2529.00000000,2528.00000000,2528.90000000,100.00000000';

describe('load_smc_candles', () => {
  it('парсит две строки в две свечи с точными значениями Big', () => {
    const { candles } = load_smc_candles(TWO_ROWS);
    expect(candles).toHaveLength(2);
    expect(candles[0]!.ts).toBe(1748736000);
    expect(candles[0]!.c).toBeInstanceOf(Big);
    expect(candles[0]!.c.eq(Big('2528.52'))).toBe(true);
    expect(candles[0]!.o.eq(Big('2528.06'))).toBe(true);
    expect(candles[0]!.v.eq(Big('232.6209'))).toBe(true);
  });

  it('пропускает заголовочную и битую строки', () => {
    const text = 'open_time,open,high,low,close,volume\n' + TWO_ROWS + '\nмусор,битая,строка';
    const { candles } = load_smc_candles(text);
    expect(candles).toHaveLength(2);
  });

  it('дедуплицирует по ts и сортирует по возрастанию', () => {
    const text =
      '1748736060,1,1,1,1,1\n' +
      '1748736000,2,2,2,2,2\n' +
      '1748736000,3,3,3,3,3';
    const { candles } = load_smc_candles(text);
    expect(candles).toHaveLength(2);
    expect(candles[0]!.ts).toBe(1748736000);
    expect(candles[1]!.ts).toBe(1748736060);
    // последняя запись для ts выигрывает при дедупе
    expect(candles[0]!.o.eq(Big('3'))).toBe(true);
  });

  it('считает пропущенные минутные бары (gaps)', () => {
    // 1748736000 и 1748736180 → пропущены 2 бара между ними
    const text =
      '1748736000,1,1,1,1,1\n' +
      '1748736180,1,1,1,1,1';
    const { gaps } = load_smc_candles(text);
    expect(gaps).toBe(2);
  });

  it('фильтрует по from/to', () => {
    const { candles } = load_smc_candles(TWO_ROWS, { from: 1748736060 });
    expect(candles).toHaveLength(1);
    expect(candles[0]!.ts).toBe(1748736060);
  });
});
