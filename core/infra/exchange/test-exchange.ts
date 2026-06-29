import Big from 'big.js';
import type { Exchange, OrderRequest } from '../../domain/exchange/types.js';
import type { Quote } from '../../domain/market/types.js';
import type { Fill } from '../../domain/trading/types.js';

export interface TestExchangeOpts {
  spread_bps?: number;   // половина спреда в каждую сторону от метки
  fee_bps?: number;      // комиссия с результата
  slippage_bps?: number; // проскальзывание против трейдера
  balances?: Record<string, number>;
}

// Бумажная биржа: мгновенное исполнение market-ордеров по текущей метке (close свечи) ± издержки.
export class TestExchange implements Exchange {
  private readonly spread_bps: number;
  private readonly fee_bps: number;
  private readonly slippage_bps: number;
  private readonly balances: Map<string, number>;
  private readonly marks = new Map<string, number>();

  constructor(opts: TestExchangeOpts = {}) {
    this.spread_bps = opts.spread_bps ?? 0;
    this.fee_bps = opts.fee_bps ?? 0;
    this.slippage_bps = opts.slippage_bps ?? 0;
    this.balances = new Map(Object.entries(opts.balances ?? {}));
  }

  // Устанавливает текущую цену пары (close свечи). Вызывается раннером live/бэктеста на каждом шаге.
  set_mark(pair: string, close: number): void {
    this.marks.set(pair, close);
  }

  async get_quote(pair: string): Promise<Quote> {
    const mark = this.marks.get(pair);
    if (mark == null) throw new Error(`нет метки цены для пары ${pair} — вызовите set_mark`);
    const half = Big(mark).times(this.spread_bps).div(10000).div(2);
    return { ask: Big(mark).plus(half).toNumber(), bid: Big(mark).minus(half).toNumber() };
  }

  async place_market_order(req: OrderRequest): Promise<Fill> {
    const [base, quote] = req.pair.split('/');
    if (base == null || quote == null) {
      throw new Error(`некорректная пара ${req.pair} — ожидается формат BASE/QUOTE`);
    }
    const slip = Big(this.slippage_bps).div(10000);
    const fee = Big(this.fee_bps).div(10000);
    if (req.side === 'buy') {
      const amount = Big(req.amount_quote ?? 0);
      const exec_price = Big(req.price).times(Big(1).plus(slip)); // покупаем чуть дороже
      const size = amount.div(exec_price).times(Big(1).minus(fee));
      if (size.eq(0)) {
        throw new Error(`нулевой размер исполнения для покупки ${req.pair} — проверьте amount_quote`);
      }
      this.adjust(quote, amount.times(-1));
      this.adjust(base, size);
      return { filled_size: size.toNumber(), filled_amount: amount.toNumber(), filled_price: amount.div(size).toNumber() };
    }
    const size = Big(req.amount_base ?? 0);
    if (size.eq(0)) {
      throw new Error(`нулевой размер исполнения для продажи ${req.pair} — проверьте amount_base`);
    }
    const exec_price = Big(req.price).times(Big(1).minus(slip)); // продаём чуть дешевле
    const proceeds = size.times(exec_price).times(Big(1).minus(fee));
    this.adjust(base, size.times(-1));
    this.adjust(quote, proceeds);
    return { filled_size: size.toNumber(), filled_amount: proceeds.toNumber(), filled_price: proceeds.div(size).toNumber() };
  }

  async get_balance(asset: string): Promise<number> {
    return this.balances.get(asset) ?? 0;
  }

  private adjust(asset: string, delta: Big): void {
    this.balances.set(asset, Big(this.balances.get(asset) ?? 0).plus(delta).toNumber());
  }
}
