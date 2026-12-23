// CLI: прогнать SMC-бэктест на исторических свечах и напечатать анализ сделок.
// Ничего не пишет в БД — только читает CSV и печатает срезы (по типу сетапа/подтверждениям) и дампы сделок.
// Запуск: npm run smc:analyze [путь_к_csv]
//   csv — по умолчанию $HOME/Downloads/eth_binance.csv
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import Big from 'big.js';
import { load_smc_candles } from '../io/smc-csv-loader.js';
import { run_smc_backtest, type SmcBacktestInput } from '../engine/run-smc-backtest.js';
import { analyze_trades, format_trade, type Bucket } from '../engine/trade-analysis.js';
import { s8 } from '../../core/domain/smc/decimal.js';

// Курсово-верная конфигурация прогона (совпадает с golden-тестом/smc:backtest).
const bt_input: Omit<SmcBacktestInput, 'candles'> = {
  start_cash: Big(10000), fee_bps: 5, slippage_bps: 2, spread_bps: 2,
  strategy: {
    risk_pct: Big('0.01'), return_window_hours: 24, stop_buffer_pct: Big('0.001'),
    tp_r_multiples: [Big(1), Big(2), Big(3)],
    tp_fractions: [Big(1).div(3), Big(1).div(3), Big(1).div(3)],
    require_htf_trend_alignment: true, stop_mode: 'ob_edge', min_confirmations: 0,
  },
  structure_htf: { fractal_wing: 2, min_gap_bars: 3 },
  structure_ltf: { fractal_wing: 2, min_gap_bars: 3 },
  liquidity: { eqh_tolerance: Big('0.0015'), liquidity_lookback: 10 },
  order_block: { impulse_min_pct: Big('0.01'), impulse_max_bars: 5, ob_max_pct: Big('0.06'), ob_zone_mode: 'candle', min_swept_swing_count: 1, enabled: true },
  range: { range_tolerance: Big('0.005'), min_touches: 2, swing_lookback: 10, enabled: false },
  fvg: { enabled: true, max_leg: 3, min_gap_pct: Big('0'), overlap_max: Big('0.5'), mitigation_pct: Big('0.5') },
};

function fmt_bucket_row(b: Bucket): string {
  return (
    `${b.key.padEnd(18)} ` +
    `${String(b.count).padStart(6)} ` +
    `${b.win_rate_pct.toFixed(2).padStart(8)}% ` +
    `${b.avg_r.toFixed(4).padStart(9)} ` +
    `${b.pnl_usd.toFixed(2).padStart(12)}`
  );
}

function print_table(title: string, buckets: Bucket[]): void {
  console.log(`\n${title}`);
  console.log(`${'срез'.padEnd(18)} ${'сделок'.padStart(6)} ${'win%'.padStart(9)} ${'avgR'.padStart(9)} ${'PnL usd'.padStart(12)}`);
  for (const b of buckets) console.log(fmt_bucket_row(b));
}

export function main(): void {
  const csv_path = process.argv[2] || `${process.env['HOME']}/Downloads/eth_binance.csv`;

  const text = readFileSync(csv_path, 'utf8');
  const { candles, gaps } = load_smc_candles(text);
  const res = run_smc_backtest({ ...bt_input, candles });
  const a = analyze_trades(res.trades);

  console.log(`SMC-анализ: свечей=${candles.length} (пропусков=${gaps}), сделок=${res.trades.length}`);
  console.log(
    `\nОбщий свод: сделок=${a.total.count}, win%=${a.total.win_rate_pct.toFixed(2)}, ` +
    `avgR=${a.total.avg_r.toFixed(4)}, PnL=${a.total.pnl_usd.toFixed(2)} usd`,
  );
  console.log(
    `Сводка бэктеста: pnl=${s8(res.summary.pnl_usd)} usd, pnl%=${s8(res.summary.pnl_pct)}, ` +
    `max_dd%=${s8(res.summary.max_drawdown_pct)}, avg_hold=${s8(res.summary.avg_hold_bars)} баров`,
  );

  print_table('Разбивка по типу сетапа:', a.by_setup);
  print_table('Разбивка по подтверждениям (что реально помогает):', a.by_confirmation);

  const by_r = [...res.trades].sort((x, y) => y.r_multiple.cmp(x.r_multiple));
  console.log('\nТОП-3 сделки по R:');
  for (const t of by_r.slice(0, 3)) console.log('  ' + format_trade(t));
  console.log('\nХУДшие 3 сделки по R:');
  for (const t of by_r.slice(-3).reverse()) console.log('  ' + format_trade(t));
}

// Авто-запуск только при прямом вызове как скрипт (не при импорте).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error('smc-analyze:', e);
    process.exit(1);
  }
}
