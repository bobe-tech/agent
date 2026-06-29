import { describe, it, expect } from 'vitest';
import { run_trade_tick } from '../../application/trade-tick.js';
import { no_stop_dca, type NoStopDcaParams } from '../../domain/strategy/no-stop-dca.js';
import { TestExchange } from '../../infra/exchange/test-exchange.js';
import type { DomainPosition } from '../../domain/trading/types.js';
import type { Exchange } from '../../domain/exchange/types.js';
import { candles, long_series, shallow_dip } from '../helpers/candles.js';

const params: NoStopDcaParams = {
  side_mode: 'long', sizes_usd: [100, 200, 400], adx_mult_threshold: 30, adx_mult_lo: 1, adx_mult_hi: 1.3,
  avg2_atr_mult: 2, crsi_buy: 20, crsi_window_hours: 3, high_window_hours: 24,
  crsi_rsi_period: 3, crsi_streak_period: 2, crsi_rank_period: 100, max_adds: 2,
};

describe('run_trade_tick (интеграция домен + TestExchange)', () => {
  it('HOLD не создаёт ордеров и не меняет позицию', async () => {
    const bars = candles(Array.from({ length: 200 }, (_, i) => 100 + i));
    const ex = new TestExchange({ balances: { USDT: 1000 } });
    ex.set_mark('TEST/USDT', bars[bars.length - 1]!.c);
    let saved: DomainPosition | null = null;
    const r = await run_trade_tick({
      pair: 'TEST/USDT', candles: bars, params, strategy: no_stop_dca, exchange: ex,
      now: bars[bars.length - 1]!.ts + 60,
      load_position: async () => null,
      save_position: async (p) => { saved = p; return p; },
      append_journal: async () => {},
      load_crsi_samples: async () => [],
      next_order_id: () => 'o1',
    });
    expect(r.decision.action).toBe('HOLD');
    expect(saved).toBeNull();
  });

  it('OPEN_LONG исполняется через биржу по ask (спред>0) и сохраняет позицию с filled-ордером', async () => {
    const bars = candles(long_series(shallow_dip));
    const mark = bars[bars.length - 1]!.c;
    // Ненулевой спред (10 bps) → ask≠bid. Спред мал относительно порогов входа, поэтому OPEN_LONG
    // всё равно срабатывает (сигнал считается по live_close/CRSI, а не по котировкам).
    const ex = new TestExchange({ balances: { USDT: 1000 }, spread_bps: 10 });
    ex.set_mark('TEST/USDT', mark);
    // Безусловная проверка вырождения ask/bid: при спреде>0 ask строго выше bid и выше метки.
    const quote = await ex.get_quote('TEST/USDT');
    expect(quote.ask).toBeGreaterThan(quote.bid);
    expect(quote.ask).toBeGreaterThan(mark);
    let saved: DomainPosition | null = null;
    const r = await run_trade_tick({
      pair: 'TEST/USDT', candles: bars, params, strategy: no_stop_dca, exchange: ex,
      now: bars[bars.length - 1]!.ts + 60,
      load_position: async () => null,
      save_position: async (p) => { saved = p; return p; },
      append_journal: async () => {},
      // Кроссинг задаётся явно: низкий сохранённый отсчёт crsi=5 < crsi_buy=20 в окне.
      load_crsi_samples: async (_pair, now) => [{ ts: now - 3600, crsi: 5 }],
      next_order_id: () => 'o1',
    });
    expect(r.decision.action).toBe('OPEN_LONG');
    expect(saved).not.toBeNull();
    expect(saved!.opened_size).toBeGreaterThan(0);
    expect(saved!.orders[0]!.status).toBe('filled');
    // Вход исполнился по ask, который выше метки цены (спред оплачен покупателем).
    expect(saved!.orders[0]!.filled_price).toBeGreaterThan(mark);
  });

  it('журнал пишется при ошибке исполнения, и ошибка пробрасывается', async () => {
    const bars = candles(long_series(shallow_dip));
    const base_ex = new TestExchange({ balances: { USDT: 1000 } });
    base_ex.set_mark('TEST/USDT', bars[bars.length - 1]!.c);
    // Биржа, чей place_market_order бросает: исполнение OPEN_LONG падает.
    const ex_throws: Exchange = {
      get_quote: (p) => base_ex.get_quote(p),
      place_market_order: async () => { throw new Error('биржа недоступна'); },
      get_balance: (a) => base_ex.get_balance(a),
    };
    let journaled = false;
    let saved: DomainPosition | null = null;
    const deps = {
      pair: 'TEST/USDT', candles: bars, params, strategy: no_stop_dca, exchange: ex_throws,
      now: bars[bars.length - 1]!.ts + 60,
      load_position: async () => null,
      save_position: async (p: DomainPosition) => { saved = p; return p; },
      append_journal: async () => { journaled = true; },
      load_crsi_samples: async (_pair: string, now: number) => [{ ts: now - 3600, crsi: 5 }],
      next_order_id: () => 'o1',
    };
    await expect(run_trade_tick(deps)).rejects.toThrow('биржа недоступна');
    expect(journaled).toBe(true); // тик не потерян: журнал записан несмотря на ошибку
    expect(saved).toBeNull();     // позиция не сохранена
  });

  it('журнал пишется при HOLD (без ордеров и без сохранения позиции)', async () => {
    const bars = candles(Array.from({ length: 200 }, (_, i) => 100 + i));
    const ex = new TestExchange({ balances: { USDT: 1000 } });
    ex.set_mark('TEST/USDT', bars[bars.length - 1]!.c);
    let journaled = false;
    let saved: DomainPosition | null = null;
    const r = await run_trade_tick({
      pair: 'TEST/USDT', candles: bars, params, strategy: no_stop_dca, exchange: ex,
      now: bars[bars.length - 1]!.ts + 60,
      load_position: async () => null,
      save_position: async (p) => { saved = p; return p; },
      append_journal: async () => { journaled = true; },
      load_crsi_samples: async () => [],
      next_order_id: () => 'o1',
    });
    expect(r.decision.action).toBe('HOLD');
    expect(journaled).toBe(true); // журнал пишется и при HOLD
    expect(saved).toBeNull();
  });
});
