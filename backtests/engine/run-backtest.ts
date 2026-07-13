import { run_trade_tick } from '../../core/application/trade-tick.js';
import { history_limit } from '../../core/application/history-window.js';
import { no_stop_dca } from '../../core/domain/strategy/no-stop-dca.js';
import { TestExchange } from '../../core/infra/exchange/test-exchange.js';
import { H1Builder } from './h1-builder.js';
import { MemoryStore } from '../adapters/memory-store.js';
import { build_backtest_deps } from './build-deps.js';
import { compute_metrics } from '../metrics/compute-metrics.js';
import type { BacktestInput, BacktestResult } from './types.js';

// Один прогон: минута → формирующийся H1 → run_trade_tick (memory) → точка equity.
export async function run_backtest(input: BacktestInput): Promise<BacktestResult> {
  const started = Date.now();
  const [base_asset, quote_asset] = input.pair.split('/');
  if (!base_asset || !quote_asset) throw new Error(`некорректная пара ${input.pair}`);

  // Период прогрева: число ЗАКРЫТЫХ H1-баров, после которого индикаторы стратегии готовы и она может
  // торговать. По умолчанию = required_history стратегии; переопределяется warmup_bars (в т.ч. в тестах).
  // Тики прогрева ПРОГОНЯЕМ (CRSI-окно копится), но в кривую/метрики НЕ пишем — все метрики считаются
  // только по активному периоду (после прогрева).
  const warmup_bars = input.warmup_bars ?? no_stop_dca.required_history;

  const exchange = new TestExchange({
    balances: { [quote_asset]: input.start_balance_usd },
    spread_bps: input.spread_bps, fee_bps: input.fee_bps, slippage_bps: input.slippage_bps,
  });
  const store = new MemoryStore();
  const deps = build_backtest_deps({ pair: input.pair, params: input.params, exchange, store });
  const h1 = new H1Builder();
  // Окно истории строго как в live (tick.ts): стратегия видит только последние history_window баров.
  // Без этого дневной ATR/ADX/CRSI (сглаживание Уайлдера) считались бы по всей истории и расходились с
  // боевыми решениями; заодно снимает O(n²) — compute_features работает по ограниченному окну.
  const history_window = history_limit(no_stop_dca);
  let active_from = 0; // ts первого активного тика (конец прогрева); 0 — прогрев не закончился

  for (const minute of input.candles) {
    const bars = h1.push(minute);
    // Нужен хотя бы один ЗАКРЫТЫЙ H1-бар (последний — формирующийся), иначе compute_features бросит.
    if (bars.length < 2) continue;

    deps.candles = bars.length > history_window ? bars.slice(-history_window) : bars;
    deps.now = minute.ts + 60; // конец минуты: формирующийся бар ещё не закрыт → живой CRSI/high_24h
    exchange.set_mark(input.pair, minute.c);

    const { decision, position } = await run_trade_tick(deps);

    // Прогрев: тик прогнали (CRSI-окно пополнилось), но в кривую/метрики не пишем.
    const closed_bars = bars.length - 1; // последний бар — формирующийся
    if (closed_bars < warmup_bars) continue;
    if (active_from === 0) active_from = minute.ts;

    const usdt = await exchange.get_balance(quote_asset);
    const base = await exchange.get_balance(base_asset);
    const equity = usdt + base * minute.c;
    const active = position?.status === 'active' ? position : null;
    const f = decision.features_snapshot;
    store.record_tick({
      ts: minute.ts, action: decision.action, equity_usd: equity, mark: minute.c,
      in_market: active != null, capital_used_usd: active?.opened_amount ?? 0,
      crsi: f.crsi, hv: f.hv, dv: f.dv, adx_mult: f.adx_mult, live_close: f.live_close, high_24h: f.high_24h,
    });
  }

  return {
    run: {
      pair: input.pair, cadence: 'minute', csv_name: input.csv_name, csv_sha256: input.csv_sha256,
      candles_count: input.candles.length,
      range_from: input.candles[0]?.ts ?? 0,
      range_to: input.candles[input.candles.length - 1]?.ts ?? 0,
      spread_bps: input.spread_bps, fee_bps: input.fee_bps, slippage_bps: input.slippage_bps,
      start_balance_usd: input.start_balance_usd, params: input.params,
      warmup_bars, active_from, duration_ms: Date.now() - started,
    },
    metrics: compute_metrics(store, input),
    positions: store.all_positions(),
    ticks: store.ticks(),
  };
}
