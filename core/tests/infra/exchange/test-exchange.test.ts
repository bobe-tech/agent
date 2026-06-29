import { describe, it, expect } from 'vitest';
import { TestExchange } from '../../../infra/exchange/test-exchange.js';

describe('TestExchange', () => {
  it('get_quote выводит bid/ask из метки со спредом', async () => {
    const ex = new TestExchange({ spread_bps: 100 }); // 1%
    ex.set_mark('TEST/USDT', 100);
    const q = await ex.get_quote('TEST/USDT');
    expect(q.ask).toBeCloseTo(100.5, 6);
    expect(q.bid).toBeCloseTo(99.5, 6);
  });

  it('покупка тратит USDT и начисляет базу (мгновенно)', async () => {
    const ex = new TestExchange({ balances: { USDT: 1000 } });
    ex.set_mark('TEST/USDT', 100);
    const fill = await ex.place_market_order({ pair: 'TEST/USDT', side: 'buy', amount_quote: 100, price: 100 });
    expect(fill.filled_amount).toBe(100);
    expect(fill.filled_size).toBeCloseTo(1, 6);
    expect(await ex.get_balance('USDT')).toBe(900);
    expect(await ex.get_balance('TEST')).toBeCloseTo(1, 6);
  });

  it('продажа возвращает USDT и списывает базу', async () => {
    const ex = new TestExchange({ balances: { USDT: 0, TEST: 1 } });
    ex.set_mark('TEST/USDT', 120);
    const fill = await ex.place_market_order({ pair: 'TEST/USDT', side: 'sell', amount_base: 1, price: 120 });
    expect(fill.filled_size).toBe(1);
    expect(fill.filled_amount).toBeCloseTo(120, 6);
    expect(await ex.get_balance('TEST')).toBe(0);
  });

  it('комиссия уменьшает полученное', async () => {
    const ex = new TestExchange({ balances: { USDT: 1000 }, fee_bps: 100 }); // 1%
    ex.set_mark('TEST/USDT', 100);
    const fill = await ex.place_market_order({ pair: 'TEST/USDT', side: 'buy', amount_quote: 100, price: 100 });
    expect(fill.filled_size).toBeCloseTo(0.99, 6);
  });

  it('slippage_bps сдвигает цену исполнения против трейдера', async () => {
    // покупка: исполнение дороже метки → меньше базы (100 / 101 при 1% проскальзывании)
    const buyer = new TestExchange({ balances: { USDT: 1000 }, slippage_bps: 100 }); // 1%
    buyer.set_mark('TEST/USDT', 100);
    const buy = await buyer.place_market_order({ pair: 'TEST/USDT', side: 'buy', amount_quote: 100, price: 100 });
    expect(buy.filled_size).toBeCloseTo(100 / 101, 6);

    // продажа: исполнение дешевле метки → меньше выручки (1 * 99 при 1% проскальзывании)
    const seller = new TestExchange({ balances: { TEST: 1 }, slippage_bps: 100 }); // 1%
    seller.set_mark('TEST/USDT', 100);
    const sell = await seller.place_market_order({ pair: 'TEST/USDT', side: 'sell', amount_base: 1, price: 100 });
    expect(sell.filled_amount).toBeCloseTo(99, 6);
  });

  it('get_quote бросает, если метка не задана', async () => {
    const ex = new TestExchange();
    await expect(ex.get_quote('TEST/USDT')).rejects.toThrow();
  });

  it('place_market_order бросает на паре без слэша', async () => {
    const ex = new TestExchange({ balances: { USDT: 1000 } });
    await expect(
      ex.place_market_order({ pair: 'TESTUSDT', side: 'buy', amount_quote: 100, price: 100 }),
    ).rejects.toThrow();
  });

  it('place_market_order бросает при нулевом размере', async () => {
    const ex = new TestExchange({ balances: { USDT: 1000 } });
    await expect(
      ex.place_market_order({ pair: 'TEST/USDT', side: 'buy', amount_quote: 0, price: 100 }),
    ).rejects.toThrow();
  });

  it('get_balance неизвестного актива возвращает 0', async () => {
    const ex = new TestExchange();
    expect(await ex.get_balance('UNKNOWN')).toBe(0);
  });
});
