import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { FuturesExchange } from '../../../../domain/smc/exchange/futures-exchange.js';

describe('FuturesExchange', () => {
  it('LONG: рост метки поднимает equity, закрытие фиксирует PnL (без издержек)', () => {
    const fx = new FuturesExchange({ start_cash: Big(10000) });
    fx.set_mark(Big(100));
    fx.open('LONG', Big(10), Big(100));
    fx.set_mark(Big(110));
    expect(fx.equity().eq(10100)).toBe(true); // 10000 + 10*(110-100)
    const { realized_pnl } = fx.close(Big(10), Big(110));
    expect(realized_pnl.eq(100)).toBe(true);
    expect(fx.position()).toBeNull();
    expect(fx.cash().eq(10100)).toBe(true);
    expect(fx.equity().eq(10100)).toBe(true);
  });

  it('SHORT: падение метки поднимает equity (знаковый PnL)', () => {
    const fx = new FuturesExchange({ start_cash: Big(10000) });
    fx.open('SHORT', Big(10), Big(100));
    fx.set_mark(Big(90));
    expect(fx.equity().eq(10100)).toBe(true); // 10000 + 10*(100-90)
    const { realized_pnl } = fx.close(Big(10), Big(90));
    expect(realized_pnl.eq(100)).toBe(true);
    expect(fx.cash().eq(10100)).toBe(true);
  });

  it('частичное закрытие: реализуется доля, остаток тянет нереализованный', () => {
    const fx = new FuturesExchange({ start_cash: Big(10000) });
    fx.open('LONG', Big(10), Big(100));
    fx.set_mark(Big(120));
    const r = fx.close(Big(5), Big(120));
    expect(r.realized_pnl.eq(100)).toBe(true); // 5*(120-100)
    expect(fx.position()).not.toBeNull();
    expect(fx.position()!.size.eq(5)).toBe(true);
    expect(fx.position()!.realized_pnl.eq(100)).toBe(true);
    expect(fx.equity().eq(10200)).toBe(true); // cash 10100 + нереализ. 5*(120-100)=100
  });

  it('издержки: комиссия списывается, вход дороже по слиппеджу для LONG', () => {
    const fee = new FuturesExchange({ start_cash: Big(10000), fee_bps: 10 }); // 0.1%
    fee.open('LONG', Big(10), Big(100));
    expect(fee.cash().eq(9999)).toBe(true); // fee = 10*100*0.001 = 1
    const r = fee.close(Big(10), Big(110));
    // gross 100, fee выхода = 10*110*0.001 = 1.1, realized = 98.9
    expect(r.realized_pnl.eq(98.9)).toBe(true);
    expect(fee.cash().eq(10097.9)).toBe(true);

    const slip = new FuturesExchange({ start_cash: Big(10000), slippage_bps: 10 });
    slip.open('LONG', Big(10), Big(100));
    expect(slip.position()!.entry_price.eq(100.1)).toBe(true); // 100*(1+0.001)
  });

  it('долив того же направления: entry_price = взвешенное среднее', () => {
    const fx = new FuturesExchange({ start_cash: Big(100000) });
    fx.open('LONG', Big(10), Big(100));
    fx.open('LONG', Big(10), Big(120));
    expect(fx.position()!.size.eq(20)).toBe(true);
    expect(fx.position()!.entry_price.eq(110)).toBe(true); // (100*10 + 120*10)/20
  });

  it('строгое закрытие: ровно на размер позиции обнуляет позицию', () => {
    const fx = new FuturesExchange({ start_cash: Big(10000) });
    fx.open('LONG', Big(10), Big(100));
    const { realized_pnl } = fx.close(Big(10), Big(110));
    expect(realized_pnl.eq(100)).toBe(true); // 10*(110-100)
    expect(fx.position()).toBeNull(); // позиция полностью закрыта
    expect(fx.cash().eq(10100)).toBe(true);
  });

  it('строгое закрытие: закрытие больше размера позиции бросает (без клипа)', () => {
    const fx = new FuturesExchange({ start_cash: Big(10000) });
    fx.open('LONG', Big(10), Big(100));
    expect(() => fx.close(Big(20), Big(100))).toThrow();
    // позиция не тронута
    expect(fx.position()!.size.eq(10)).toBe(true);
  });

  it('частичное закрытие оставляет позицию открытой с остатком', () => {
    const part = new FuturesExchange({ start_cash: Big(10000) });
    part.open('LONG', Big(10), Big(100));
    part.close(Big(5), Big(110));
    expect(part.position()).not.toBeNull();
    expect(part.position()!.size.eq(5)).toBe(true);
  });

  it('ошибки: закрыть без позиции / больше размера / противоположная сторона / нулевой размер', () => {
    const fx = new FuturesExchange({ start_cash: Big(10000) });
    expect(() => fx.close(Big(1), Big(100))).toThrow();
    fx.open('LONG', Big(10), Big(100));
    expect(() => fx.close(Big(20), Big(100))).toThrow();
    expect(() => fx.open('SHORT', Big(5), Big(100))).toThrow();
    expect(() => fx.open('LONG', Big(0), Big(100))).toThrow();
    expect(() => fx.close(Big(0), Big(100))).toThrow();
  });
});
