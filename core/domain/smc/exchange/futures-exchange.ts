import Big from 'big.js';
import type { Dec } from '../decimal.js';
import type { Side, FuturesFill, FuturesPosition } from './types.js';

export interface FuturesExchangeOpts {
  start_cash: Dec;
  fee_bps?: number;
  slippage_bps?: number;
  spread_bps?: number;
}

interface OpenPos { side: Side; size: Big; entry: Big; realized: Big; }

// Бумажная фьючерс-биржа: одна позиция LONG/SHORT, знаковый PnL в USDT, частичные закрытия,
// издержки в bps. equity = cash + нереализованный по последней метке. Плечо не моделируется
// (кап — в сайзинге). Big.js для точности денег.
export class FuturesExchange {
  private cash_big: Big;
  private readonly fee_bps: number;
  private readonly adverse_bps: number;
  private mark: Big = Big(0);
  private pos: OpenPos | null = null;

  constructor(opts: FuturesExchangeOpts) {
    this.cash_big = opts.start_cash;
    this.fee_bps = opts.fee_bps ?? 0;
    this.adverse_bps = (opts.slippage_bps ?? 0) + (opts.spread_bps ?? 0) / 2;
  }

  set_mark(price: Dec): void {
    this.mark = price;
  }

  open(side: Side, size: Dec, price: Dec): FuturesFill {
    if (size.lte(0)) throw new Error(`размер открытия должен быть > 0, получено ${size.toString()}`);
    if (this.pos && this.pos.side !== side) {
      throw new Error(`нельзя открыть ${side} поверх ${this.pos.side} — сначала закройте позицию`);
    }
    const exec = this.exec_price(price, side === 'LONG' ? 'buy' : 'sell');
    const fee = size.times(exec).times(this.fee_bps).div(10000);
    this.cash_big = this.cash_big.minus(fee);
    if (!this.pos) {
      this.pos = { side, size, entry: exec, realized: Big(0) };
    } else {
      const new_size = this.pos.size.plus(size);
      this.pos.entry = this.pos.entry.times(this.pos.size).plus(exec.times(size)).div(new_size);
      this.pos.size = new_size;
    }
    return { size, price: exec, fee };
  }

  close(size: Dec, price: Dec): { fill: FuturesFill; realized_pnl: Dec } {
    if (!this.pos) throw new Error('нет открытой позиции для закрытия');
    if (size.lte(0)) throw new Error(`размер закрытия должен быть > 0, получено ${size.toString()}`);
    if (size.gt(this.pos.size)) {
      throw new Error(`размер закрытия ${size.toString()} больше позиции ${this.pos.size.toString()}`);
    }
    const exec = this.exec_price(price, this.pos.side === 'LONG' ? 'sell' : 'buy');
    const gross = this.pos.side === 'LONG'
      ? size.times(exec.minus(this.pos.entry))
      : size.times(this.pos.entry.minus(exec));
    const fee = size.times(exec).times(this.fee_bps).div(10000);
    const realized = gross.minus(fee);
    this.cash_big = this.cash_big.plus(realized);
    this.pos.size = this.pos.size.minus(size);
    this.pos.realized = this.pos.realized.plus(realized);
    const fill: FuturesFill = { size, price: exec, fee };
    if (this.pos.size.eq(0)) this.pos = null;
    return { fill, realized_pnl: realized };
  }

  position(): FuturesPosition | null {
    if (!this.pos) return null;
    return {
      side: this.pos.side, size: this.pos.size,
      entry_price: this.pos.entry, realized_pnl: this.pos.realized,
    };
  }

  cash(): Dec {
    return this.cash_big;
  }

  equity(): Dec {
    if (!this.pos) return this.cash_big;
    const unreal = this.pos.side === 'LONG'
      ? this.pos.size.times(this.mark.minus(this.pos.entry))
      : this.pos.size.times(this.pos.entry.minus(this.mark));
    return this.cash_big.plus(unreal);
  }

  private exec_price(price: Big, dir: 'buy' | 'sell'): Big {
    const adj = Big(this.adverse_bps).div(10000);
    return dir === 'buy' ? price.times(Big(1).plus(adj)) : price.times(Big(1).minus(adj));
  }
}
