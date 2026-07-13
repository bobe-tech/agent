import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { dec, s8 } from '../../../domain/smc/decimal.js';

describe('dec', () => {
  it('парсит десятичную строку CSV в Big без потери точности', () => {
    const x = dec('2528.53000000');
    expect(x).toBeInstanceOf(Big);
    expect(x.eq(Big('2528.53'))).toBe(true);
  });

  it('сложение через строки точное (0.1 + 0.2 === 0.3)', () => {
    expect(dec('0.1').plus(dec('0.2')).toFixed(8)).toBe('0.30000000');
    expect(dec('0.1').plus(dec('0.2')).eq(dec('0.3'))).toBe(true);
  });
});

describe('s8', () => {
  it('форматирует ровно 8 знаков после запятой', () => {
    expect(s8(Big('24.3902439'))).toBe('24.39024390');
    expect(s8(Big('1'))).toBe('1.00000000');
  });
});
