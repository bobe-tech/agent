// CLI: прогнать SMC-бэктест на исторических свечах и записать сделки в БД (positions/orders),
// чтобы существующий api/front их показывал.
// Запуск: npm run smc:backtest [путь_к_csv] [пара]
//   csv  — по умолчанию $HOME/Downloads/eth_binance.csv
//   пара — по умолчанию ETH/USDT
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import Big from 'big.js';
import { load_smc_candles } from '../io/smc-csv-loader.js';
import { run_smc_backtest, type SmcBacktestInput } from '../engine/run-smc-backtest.js';
import { ensureSmcParams, writeSmcTrades } from '../persistence/smc-writer.js';
import { createPool, getPool } from '../../core/db.js';
import { s8 } from '../../core/domain/smc/decimal.js';

// Курсово-верная конфигурация прогона (совпадает с golden-тестом).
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

// Сериализуемый снимок конфигурации для params.config (JSONB) — без Big-объектов.
const params_config: Record<string, unknown> = {
  strategy: 'smc',
  side_mode: 'both',
  // База ROI/APR для SMC = депозит бэктеста (start_cash), а не сумма лестницы DCA sizes_usd.
  deposit_usd: 10000,
  risk_pct: 0.01,
  return_window_hours: 24,
  stop_buffer_pct: 0.001,
  tp_r_multiples: [1, 2, 3],
  tp_fractions: ['1/3', '1/3', '1/3'],
  require_htf_trend_alignment: true,
  stop_mode: 'ob_edge',
  min_confirmations: 0,
  order_block_enabled: true,
  range_enabled: false,
  fvg_enabled: true,
  fvg_max_leg: 3,
  fvg_min_gap_pct: 0,
  fvg_overlap_max: 0.5,
  fvg_mitigation_pct: 0.5,
  fee_bps: 5,
  slippage_bps: 2,
  spread_bps: 2,
  impulse_min_pct: 0.01,
  ob_max_pct: 0.06,
  min_swept_swing_count: 1,
  range_tolerance: 0.005,
  range_min_touches: 2,
  range_swing_lookback: 10,
};

export async function main(): Promise<void> {
  const csv_path = process.argv[2] || `${process.env['HOME']}/Downloads/eth_binance.csv`;
  const pair = process.argv[3] || 'ETH/USDT';

  const text = readFileSync(csv_path, 'utf8');
  const { candles, gaps } = load_smc_candles(text);
  const res = run_smc_backtest({ ...bt_input, candles });

  createPool();
  try {
    const version = await ensureSmcParams(pair, params_config);
    await writeSmcTrades(pair, version, res.trades);
    console.log(
      `SMC-бэктест ${pair}: свечей=${candles.length} (пропусков=${gaps}), ` +
      `сделок=${res.trades.length}, записано позиций=${res.trades.length}, версия params=${version}`,
    );
    console.log(
      `сводка: pnl=${s8(res.summary.pnl_usd)} usd, pnl%=${s8(res.summary.pnl_pct)}, ` +
      `winrate=${s8(res.summary.win_rate_pct)}%, avg_r=${s8(res.summary.avg_r)}`,
    );
  } finally {
    await getPool().end();
  }
}

// Авто-запуск только при прямом вызове как скрипт (не при импорте).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('smc-backtest:', e);
    process.exit(1);
  });
}
