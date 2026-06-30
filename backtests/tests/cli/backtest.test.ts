import { describe, it, expect } from 'vitest';
import { parse_args } from '../../cli/backtest.js';

describe('parse_args', () => {
  it('разбирает обязательные и опциональные флаги с дефолтами', () => {
    const a = parse_args(['--pair', 'ETH/USDT', '--csv', 'data/eth.csv']);
    expect(a.pair).toBe('ETH/USDT');
    expect(a.csv).toBe('data/eth.csv');
    expect(a.spread_bps).toBe(10);   // дефолт
    expect(a.fee_bps).toBe(0);
    expect(a.start_balance).toBe(1_000_000);
    expect(a.from).toBeUndefined();
  });

  it('переопределяет издержки, баланс и окно дат', () => {
    const a = parse_args([
      '--pair', 'ETH/USDT', '--csv', 'x.csv',
      '--spread-bps', '5', '--fee-bps', '2', '--slippage-bps', '1',
      '--start-balance', '5000', '--from', '2025-01-01', '--to', '2025-12-31',
    ]);
    expect(a.spread_bps).toBe(5);
    expect(a.fee_bps).toBe(2);
    expect(a.slippage_bps).toBe(1);
    expect(a.start_balance).toBe(5000);
    expect(a.from).toBe(Math.floor(Date.parse('2025-01-01') / 1000));
    expect(a.to).toBe(Math.floor(Date.parse('2025-12-31') / 1000));
  });

  it('бросает при отсутствии --pair или --csv', () => {
    expect(() => parse_args(['--csv', 'x.csv'])).toThrow();
    expect(() => parse_args(['--pair', 'ETH/USDT'])).toThrow();
  });
});
