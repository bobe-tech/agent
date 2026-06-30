import type { TradeTickDeps } from '../../core/application/trade-tick.js';
import { no_stop_dca, type NoStopDcaParams } from '../../core/domain/strategy/no-stop-dca.js';
import { TestExchange } from '../../core/infra/exchange/test-exchange.js';
import { make_memory_repos } from '../adapters/memory-repos.js';
import type { MemoryStore } from '../adapters/memory-store.js';

export interface BuildBacktestDepsArgs {
  pair: string;
  params: NoStopDcaParams;
  exchange: TestExchange;
  store: MemoryStore;
}

export type BacktestDeps = TradeTickDeps<NoStopDcaParams> & { exchange: TestExchange };

// Собирает зависимости тика для бэктеста: стратегия no-stop-dca (v1 — единственная), memory-repos,
// детерминированный монотонный next_order_id. Драйвер run_backtest на каждом тике мутирует candles/now
// и зовёт exchange.set_mark — поэтому deps собираются один раз, без аллокаций в цикле.
export function build_backtest_deps(args: BuildBacktestDepsArgs): BacktestDeps {
  const repos = make_memory_repos(args.store);
  let seq = 0;
  return {
    pair: args.pair,
    candles: [],
    params: args.params,
    now: 0,
    strategy: no_stop_dca,
    exchange: args.exchange,
    load_position: repos.load_position,
    save_position: repos.save_position,
    append_journal: repos.append_journal,
    load_crsi_samples: (p, now) => repos.load_crsi_samples(p, args.params.crsi_window_hours, now),
    next_order_id: () => `o${++seq}`,
  };
}
