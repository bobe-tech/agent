// CLI бэктеста: читает CSV-минутки, прогоняет стратегию через формирующийся H1, пишет результат в pgsql.
// Запуск: npm run backtest -- --pair ETH/USDT --csv data/ETHUSDT-1m.csv [--from --to --spread-bps ...] [--params p.json]
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPool, getPool } from '../../core/infra/persistence/db.js';
import type { NoStopDcaParams } from '../../core/domain/strategy/no-stop-dca.js';
import { DEFAULT_NO_STOP_DCA_PARAMS as DEFAULT_PARAMS } from '../../core/domain/strategy/default-params.js';
import { load_candles_csv } from '../io/csv-loader.js';
import { run_backtest } from '../engine/run-backtest.js';
import { write_backtest } from '../persistence/backtests-writer.js';

// Дефолтные параметры берём из единого источника истины (core/domain/strategy/default-params.ts),
// чтобы они не дрейфовали относительно live (core/cli/tick.ts). --params мёржит поверх дефолтов.

export interface BacktestArgs {
  pair: string;
  csv: string;
  spread_bps: number;
  fee_bps: number;
  slippage_bps: number;
  start_balance: number;
  from?: number;
  to?: number;
  params_file?: string;
}

function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
}

function num(v: string | undefined, d: number): number {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) ? n : d;
}

function date_sec(v: string | undefined): number | undefined {
  if (v == null || v === '') return undefined;
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) throw new Error(`некорректная дата: ${v}`);
  return Math.floor(ms / 1000);
}

export function parse_args(argv: string[]): BacktestArgs {
  const pair = flag(argv, '--pair');
  const csv = flag(argv, '--csv');
  if (!pair) throw new Error('нужен флаг --pair (например, ETH/USDT)');
  if (!csv) throw new Error('нужен флаг --csv (путь к минутному CSV)');
  return {
    pair,
    csv,
    spread_bps: num(flag(argv, '--spread-bps'), 10),
    fee_bps: num(flag(argv, '--fee-bps'), 0),
    slippage_bps: num(flag(argv, '--slippage-bps'), 0),
    start_balance: num(flag(argv, '--start-balance'), 1_000_000),
    from: date_sec(flag(argv, '--from')),
    to: date_sec(flag(argv, '--to')),
    params_file: flag(argv, '--params'),
  };
}

function load_params(file: string | undefined): NoStopDcaParams {
  if (!file) return DEFAULT_PARAMS;
  const override = JSON.parse(readFileSync(file, 'utf8')) as Partial<NoStopDcaParams>;
  return { ...DEFAULT_PARAMS, ...override };
}

export async function main(): Promise<void> {
  const args = parse_args(process.argv.slice(2));
  const text = readFileSync(args.csv, 'utf8');
  const csv_sha256 = createHash('sha256').update(text).digest('hex');
  const { candles, gaps } = load_candles_csv(text, { from: args.from, to: args.to });
  if (candles.length === 0) throw new Error('после фильтрации не осталось свечей');
  if (gaps > 0) console.warn(`внимание: пропусков минут в CSV: ${gaps}`);

  const params = load_params(args.params_file);
  const result = await run_backtest({
    pair: args.pair, candles, params,
    start_balance_usd: args.start_balance,
    spread_bps: args.spread_bps, fee_bps: args.fee_bps, slippage_bps: args.slippage_bps,
    csv_name: basename(args.csv), csv_sha256,
  });

  createPool();
  let backtest_id: number;
  try {
    backtest_id = await write_backtest(result);
  } finally {
    await getPool().end();
  }

  const m = result.metrics;
  console.log(`бэктест #${backtest_id} ${args.pair}: свечей=${result.run.candles_count} за ${result.run.duration_ms}мс`);
  console.log(`  PnL=${m.pnl_usd.toFixed(2)} USDT (${m.pnl_pct.toFixed(2)}%) · maxDD=${m.max_drawdown_pct.toFixed(2)}%`);
  console.log(`  сделок=${m.trades_total} winrate=${m.win_rate_pct.toFixed(1)}% avg_hold=${m.avg_hold_hours.toFixed(1)}ч в рынке=${m.time_in_market_pct.toFixed(1)}%`);
}

// Авто-запуск только при прямом вызове как скрипт (не при импорте в тестах).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('backtest:', (e as Error).message);
    process.exit(1);
  });
}
