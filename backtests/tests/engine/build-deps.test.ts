import { describe, it, expect } from 'vitest';
import { build_backtest_deps } from '../../engine/build-deps.js';
import { MemoryStore } from '../../adapters/memory-store.js';
import { TestExchange } from '../../../core/infra/exchange/test-exchange.js';
import { no_stop_dca, type NoStopDcaParams } from '../../../core/domain/strategy/no-stop-dca.js';

const PARAMS: NoStopDcaParams = {
  side_mode: 'long', sizes_usd: [20, 30, 50], max_adds: 2, adx_mult_threshold: 30,
  adx_mult_lo: 1, adx_mult_hi: 1.3, avg2_atr_mult: 3, crsi_buy: 20, crsi_window_hours: 3,
  high_window_hours: 24, crsi_rsi_period: 3, crsi_streak_period: 2, crsi_rank_period: 100,
};

describe('build_backtest_deps', () => {
  it('собирает deps со стратегией, memory-repos и монотонным next_order_id', () => {
    const store = new MemoryStore();
    const exchange = new TestExchange({ balances: { USDT: 1000 } });
    const deps = build_backtest_deps({ pair: 'ETH/USDT', params: PARAMS, exchange, store });
    expect(deps.strategy).toBe(no_stop_dca);
    expect(deps.exchange).toBe(exchange);
    expect(deps.next_order_id()).toBe('o1');
    expect(deps.next_order_id()).toBe('o2');
  });

  it('load_crsi_samples замыкает crsi_window_hours из params', async () => {
    const store = new MemoryStore();
    const exchange = new TestExchange({ balances: { USDT: 1000 } });
    const deps = build_backtest_deps({ pair: 'ETH/USDT', params: { ...PARAMS, crsi_window_hours: 5 }, exchange, store });
    // нет отсчётов → пустой массив, но без ошибок (проверяем, что вызывается)
    expect(await deps.load_crsi_samples('ETH/USDT', 999)).toEqual([]);
  });
});
