// Раннер одного тика стратегии: собирает TradeTickDeps и прогоняет run_trade_tick.
// Запуск: npm run tick [PAIR]  (без аргумента — фан-аут по всем парам из активного конфига;
// config/app.json в бою, config/test.json в тестах — выбор по NODE_ENV).
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { run_trade_tick, type TradeTickDeps } from '../application/trade-tick.js';
import { no_stop_dca, type NoStopDcaParams } from '../domain/strategy/no-stop-dca.js';
import { DEFAULT_NO_STOP_DCA_PARAMS as DEFAULT_PARAMS } from '../domain/strategy/default-params.js';
import { StrategyRegistry } from '../domain/strategy/registry.js';
import { TestExchange } from '../infra/exchange/test-exchange.js';
import { load_position, save_position } from '../infra/persistence/positions-repo.js';
import { append_journal, load_crsi_samples as persistence_load_crsi_samples } from '../infra/persistence/decision-journal.js';
import { read_candles } from '../infra/persistence/candles-repo.js';
import { fetch_candles } from '../infra/market-data/binance.js';
import { query, createPool, getPool } from '../infra/persistence/db.js';
import { list_pairs, get_pair_cfg } from '../config.js';
import type { Candle } from '../domain/market/types.js';
import type { TickRepositories } from '../application/ports.js';

// pgsql-реализация порта (текущее live-поведение): дефолт для build_tick_deps.
const PG_REPOS: TickRepositories = {
  load_position,
  save_position,
  append_journal,
  load_crsi_samples: persistence_load_crsi_samples,
};

// Параметры по умолчанию (paper-trading) импортируются из единого источника истины
// (core/domain/strategy/default-params.ts) как DEFAULT_PARAMS — нужны build_tick_deps, когда конфиг
// ещё не загружен из БД (например, в smoke-тесте). main() перетирает их активной версией из таблицы params.

// Запас истории: дневной ATR-14 требует ≥15 закрытых суток (~360 H1-баров), CRSI rank_period — ещё запас.
// Берём максимум из required_history стратегии и 720 (≈30 суток H1), чтобы ADD на avg2 точно сработал.
const HISTORY_LIMIT = Math.max(no_stop_dca.required_history, 720);

// Издержки paper-trading (TestExchange) из env с реалистичными дефолтами: спред 10 bps (0.1%, половина
// в каждую сторону от метки → ask≠bid), комиссия и проскальзывание по умолчанию выключены. Сам дефолт
// конструктора TestExchange остаётся нулевым (на него опираются unit-тесты) — издержки задаём здесь явно.
// Надёжный разбор: пустое/нечисловое значение env → дефолт (а не 0/NaN).
const env_num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) ? n : d;
};
const PAPER_SPREAD_BPS = env_num(process.env.PAPER_SPREAD_BPS, 10);
const PAPER_FEE_BPS = env_num(process.env.PAPER_FEE_BPS, 0);
const PAPER_SLIPPAGE_BPS = env_num(process.env.PAPER_SLIPPAGE_BPS, 0);

// Реестр стратегий: единая точка выбора по имени (config.strategy). Новые стратегии регистрируются здесь.
const strategy_registry = new StrategyRegistry();
strategy_registry.register(no_stop_dca);

export interface BuildTickDepsOpts {
  candles?: Candle[];
  params?: NoStopDcaParams;
  now?: number;
  exchange?: TestExchange;
  strategy_name?: string;
  repos?: TickRepositories;
}

// Возвращаемый тип сужает exchange до TestExchange — main() ставит метку цены через set_mark.
export type TickDeps = TradeTickDeps<NoStopDcaParams> & { exchange: TestExchange };

// Собирает зависимости тика для пары. Синхронно и без IO — поэтому build_tick_deps можно вызвать в smoke-тесте
// без БД/сети (candles/params по умолчанию пустые/дефолтные; main() подставляет реальные). Метка цены биржи =
// последний close из переданных свечей (если есть).
export function build_tick_deps(pair: string, opts: BuildTickDepsOpts = {}): TickDeps {
  const candles = opts.candles ?? [];
  const params = opts.params ?? DEFAULT_PARAMS;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  // Приоритет у opts.exchange (тесты/бэктест); иначе — paper-trading биржа с издержками из env.
  const exchange = opts.exchange ?? new TestExchange({
    balances: { USDT: 1_000_000 },
    spread_bps: PAPER_SPREAD_BPS,
    fee_bps: PAPER_FEE_BPS,
    slippage_bps: PAPER_SLIPPAGE_BPS,
  });
  // Стратегию разрешаем через реестр по имени (из config.strategy); дефолт — no-stop-dca.
  const strategy = strategy_registry.get(opts.strategy_name ?? no_stop_dca.name) as typeof no_stop_dca;
  // Хранилище инъецируется (бэктест подставляет memory); дефолт — pgsql-адаптеры (live-поведение).
  const repos = opts.repos ?? PG_REPOS;

  // Метка = последний close свечи (живой цены больше нет — twak удалён): из неё биржа выводит bid/ask.
  const last = candles.at(-1);
  if (last) exchange.set_mark(pair, last.c);

  return {
    pair,
    candles,
    params,
    now,
    strategy,
    exchange,
    load_position: repos.load_position,
    save_position: repos.save_position,
    append_journal: repos.append_journal,
    // Окно crsi_min замкнуто из активных параметров (дефолт 3ч): отсчёты живого CRSI читаются из журнала decisions.
    load_crsi_samples: (p, now) => repos.load_crsi_samples(p, params.crsi_window_hours, now),
    // id ордера — uuid: домен дедуплицирует ордера по нему в рамках одного save, в БД id ставит IDENTITY.
    next_order_id: () => randomUUID(),
  };
}

// Приводит активный config (JSONB) из таблицы params к NoStopDcaParams (с дефолтами на случай неполноты).
function params_from_config(c: Record<string, unknown>): NoStopDcaParams {
  const num = (v: unknown, d: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  const sizes = Array.isArray(c['sizes_usd'])
    ? (c['sizes_usd'] as unknown[]).map((x) => Number(x))
    : DEFAULT_PARAMS.sizes_usd;
  return {
    side_mode: 'long',
    sizes_usd: sizes,
    max_adds: num(c['max_adds'], DEFAULT_PARAMS.max_adds),
    adx_mult_threshold: num(c['adx_mult_threshold'], DEFAULT_PARAMS.adx_mult_threshold),
    adx_mult_lo: num(c['adx_mult_lo'], DEFAULT_PARAMS.adx_mult_lo),
    adx_mult_hi: num(c['adx_mult_hi'], DEFAULT_PARAMS.adx_mult_hi),
    avg2_atr_mult: num(c['avg2_atr_mult'], DEFAULT_PARAMS.avg2_atr_mult),
    crsi_buy: num(c['crsi_buy'], DEFAULT_PARAMS.crsi_buy),
    crsi_window_hours: num(c['crsi_window_hours'], DEFAULT_PARAMS.crsi_window_hours),
    high_window_hours: num(c['high_window_hours'], DEFAULT_PARAMS.high_window_hours),
    crsi_rsi_period: num(c['crsi_rsi_period'], DEFAULT_PARAMS.crsi_rsi_period),
    crsi_streak_period: num(c['crsi_streak_period'], DEFAULT_PARAMS.crsi_streak_period),
    crsi_rank_period: num(c['crsi_rank_period'], DEFAULT_PARAMS.crsi_rank_period),
  };
}

// Активные параметры пары из БД: сами параметры и имя стратегии (config.strategy).
async function load_params(pair: string): Promise<{ params: NoStopDcaParams; strategy_name: string }> {
  const { rows } = await query<{ config: Record<string, unknown> }>(
    `SELECT config FROM params WHERE pair = $1 AND is_active LIMIT 1`,
    [pair],
  );
  const config = rows[0]?.config;
  if (!config) throw new Error(`нет активных параметров для пары ${pair}`);
  // Имя стратегии берём из конфига; дефолт — no-stop-dca (на случай старых записей без поля).
  const strategy_name = typeof config['strategy'] === 'string' ? (config['strategy'] as string) : no_stop_dca.name;
  return { params: params_from_config(config), strategy_name };
}

// История свечей ≥ required_history: сначала из БД (read_candles), при нехватке — добор с Binance.
async function load_history(pair: string): Promise<Candle[]> {
  const from_db = await read_candles(pair, '1h', HISTORY_LIMIT);
  if (from_db.length >= no_stop_dca.required_history) return from_db;
  const cfg = get_pair_cfg(pair);
  if (!cfg) return from_db; // виртуальная пара (TEST/USDT) — только БД, добора с Binance нет
  const fetched = await fetch_candles(cfg, { timeframe: '1h', limit: 1000 });
  return fetched.length > from_db.length ? fetched : from_db;
}

// Один тик одной пары: грузит параметры/историю → собирает deps → run_trade_tick → лог решения.
export async function run_pair(pair: string): Promise<void> {
  const { params, strategy_name } = await load_params(pair);
  const candles = await load_history(pair);
  const deps = build_tick_deps(pair, { candles, params, strategy_name });
  const { decision } = await run_trade_tick(deps);
  console.log(`tick ${pair}: ${decision.action} — ${decision.reason}`);
}

export async function main(): Promise<void> {
  const arg = process.argv[2];
  const pairs = arg ? [arg] : list_pairs();
  createPool();
  let failed = 0;
  try {
    for (const pair of pairs) {
      try {
        await run_pair(pair);
      } catch (e) {
        failed++;
        console.error(`tick ${pair}: ошибка — ${(e as Error).message}`);
      }
    }
  } finally {
    await getPool().end();
  }
  process.exit(failed > 0 ? 1 : 0);
}

// Авто-запуск только при прямом вызове как скрипт (не при импорте в тестах).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('tick:', e);
    process.exit(1);
  });
}
