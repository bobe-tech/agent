import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import type { Trade } from '../../../core/domain/smc/strategy/types.js';
import { analyze_trades, format_trade } from '../../engine/trade-analysis.js';

// Синтетическая сделка: минимум полей для анализа.
function make_trade(over: Partial<Trade>): Trade {
  return {
    side: 'LONG',
    entry_ts: 1_700_000_000,
    entry_price: Big('2000'),
    initial_stop: Big('1980'),
    tp_prices: [Big('2020'), Big('2040')],
    exits: [{ ts: 1_700_000_600, price: Big('2020'), size: Big('1'), reason: 'tp' }],
    pnl_usd: Big('10'),
    r_multiple: Big('1'),
    closed_ts: 1_700_000_600,
    setup_type: 'order_block',
    confirmations: ['order_block'],
    ...over,
  };
}

const trades: Trade[] = [
  make_trade({ setup_type: 'order_block', confirmations: ['order_block', 'trend_aligned'], pnl_usd: Big('30'), r_multiple: Big('1.5') }),
  make_trade({ setup_type: 'order_block', confirmations: ['order_block'], pnl_usd: Big('-10'), r_multiple: Big('-0.5') }),
  make_trade({ setup_type: 'spring', confirmations: ['spring', 'trend_aligned'], pnl_usd: Big('20'), r_multiple: Big('1') }),
];

describe('analyze_trades', () => {
  it('total: количество, победы, винрейт, средний R, суммарный PnL', () => {
    const a = analyze_trades(trades);
    expect(a.total.count).toBe(3);
    expect(a.total.wins).toBe(2); // 30 и 20 > 0, -10 нет
    expect(a.total.win_rate_pct).toBeCloseTo((2 / 3) * 100, 6);
    expect(a.total.avg_r).toBeCloseTo((1.5 - 0.5 + 1) / 3, 6);
    expect(a.total.pnl_usd).toBe(40); // 30 - 10 + 20
  });

  it('by_setup: разбивка по типу сетапа, сортировка по count убыв.', () => {
    const a = analyze_trades(trades);
    expect(a.by_setup.map((b) => b.key)).toEqual(['order_block', 'spring']);
    const ob = a.by_setup.find((b) => b.key === 'order_block')!;
    expect(ob.count).toBe(2);
    expect(ob.wins).toBe(1);
    expect(ob.pnl_usd).toBe(20); // 30 - 10
    const spring = a.by_setup.find((b) => b.key === 'spring')!;
    expect(spring.count).toBe(1);
    expect(spring.pnl_usd).toBe(20);
  });

  it('by_confirmation: тег в подмножестве только присутствующих сделок', () => {
    const a = analyze_trades(trades);
    const trend = a.by_confirmation.find((b) => b.key === 'trend_aligned')!;
    // trend_aligned только в 2 сделках (order_block+30 и spring+20) — обе в плюс.
    expect(trend.count).toBe(2);
    expect(trend.wins).toBe(2);
    expect(trend.win_rate_pct).toBe(100);
    expect(trend.pnl_usd).toBe(50);
    const ob_tag = a.by_confirmation.find((b) => b.key === 'order_block')!;
    expect(ob_tag.count).toBe(2);
  });
});

describe('format_trade', () => {
  it('содержит setup_type и confirmations', () => {
    const s = format_trade(make_trade({ setup_type: 'spring', confirmations: ['spring', 'trend_aligned'] }));
    expect(s).toContain('spring');
    expect(s).toContain('spring+trend_aligned');
    expect(s).toContain('LONG');
  });
});
