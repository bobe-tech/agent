// Первичный посев проекта: активные параметры params для всех пар загруженного конфига (long-only),
// затем прогрев свечей (1h). Идемпотентно (params вставляется по NOT EXISTS на пару).
// Тестовая пара TEST/USDT здесь НЕ сеется — в тестах её сеет vitest globalSetup (api/tests/global-setup.ts).
// Запуск: npm run install:seed
import { fileURLToPath } from 'node:url';
import { createPool, getPool, query } from '../infra/persistence/db.js';
import { fetch_candles } from '../infra/market-data/binance.js';
import { upsert_candles } from '../infra/persistence/candles-repo.js';
import { list_pairs, get_pair_cfg } from '../config.js';

// Уровни CRSI buy по парам (порог кроссинга входа/усреднения). Перенесено из core/crsi-levels.js,
// чтобы CLI был самодостаточен (crsi-levels.js удаляется на этапе чистки). Калибровка на H1.
const CRSI_BUY: Record<string, number> = {
  'ETH/USDT': 19.7,
  'CAKE/USDT': 21.5,
  'ASTER/USDT': 16,
  'XRP/USDT': 20.3,
  'ADA/USDT': 18.4,
};

// config параметров пары (JSONB в таблице params). strategy='no-stop-dca', side_mode='long'.
function config_for(crsi_buy: number): Record<string, unknown> {
  return {
    strategy: 'no-stop-dca',
    side_mode: 'long',
    sizes_usd: [20, 30, 50],
    max_adds: 2,
    adx_mult_threshold: 30,
    adx_mult_lo: 1,
    adx_mult_hi: 1.3,
    avg2_atr_mult: 3,
    crsi_window_hours: 3,
    high_window_hours: 24,
    crsi_buy,
    crsi_rsi_period: 3,
    crsi_streak_period: 2,
    crsi_rank_period: 100,
  };
}

// Идемпотентная вставка активных параметров одной пары.
async function seed_pair(pair: string, crsi_buy: number): Promise<void> {
  await query(
    `INSERT INTO params (pair, is_active, source, reason, config)
       SELECT $1::text, true, 'seed', 'install', $2::jsonb
       WHERE NOT EXISTS (SELECT 1 FROM params WHERE pair = $1::text)`,
    [pair, JSON.stringify(config_for(crsi_buy))],
  );
}

// Посев параметров: только пары загруженного конфига (list_pairs()).
export async function seed_params(): Promise<void> {
  for (const pair of list_pairs()) {
    const crsi_buy = CRSI_BUY[pair];
    if (crsi_buy == null) {
      throw new Error(`seed_params: нет уровня crsi_buy для пары ${pair} (добавьте в CRSI_BUY)`);
    }
    await seed_pair(pair, crsi_buy);
  }
}

// Прогрев: тянем 1h-свечи всех пар конфига и upsert в candles (чтобы индикаторы считались сразу).
export async function warmup_candles(): Promise<void> {
  for (const pair of list_pairs()) {
    const cfg = get_pair_cfg(pair);
    if (!cfg) continue;
    try {
      const bars = await fetch_candles(cfg, { timeframe: '1h', limit: 1000 });
      const rows = await upsert_candles(pair, '1h', bars);
      console.log(`[install] ${pair}: свечей upsert ${rows}`);
    } catch (e) {
      console.error(`[install] ${pair}: прогрев свечей не удался (${(e as Error).message}) — догонит крон`);
    }
  }
}

export async function main(): Promise<void> {
  createPool();
  try {
    await seed_params();
    console.log('[install] параметры посеяны (все пары конфига, long-only)');
    await warmup_candles();
    console.log('[install] готово');
  } finally {
    await getPool().end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('[install] ошибка', e);
    process.exit(1);
  });
}
