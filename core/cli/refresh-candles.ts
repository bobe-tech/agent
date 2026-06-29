// Крон-команда: тянет 1h-свечи всех пар из активного конфига (config/app.json в бою, config/test.json
// в тестах — выбор по NODE_ENV; один запрос/пара, limit=1000 ≈ 41 день) и
// делает upsert в таблицу candles; затем чистит устаревшие строки. API читает свечи ТОЛЬКО из БД —
// путь запроса отвязан от Binance (никаких 429/502 у пользователя).
// Запуск: npm run candles:refresh
import { fileURLToPath } from 'node:url';
import { createPool, getPool } from '../infra/persistence/db.js';
import { fetch_candles } from '../infra/market-data/binance.js';
import { upsert_candles, prune_old_candles } from '../infra/persistence/candles-repo.js';
import { list_pairs, get_pair_cfg } from '../config.js';

const LIMIT = 1000; // максимум klines Binance ≈ 41 день 1h

// Ненулевой код выхода только если совсем ничего не обновилось при наличии ошибок (для мониторинга крона).
export function exit_code(ok: number, fail: number): number {
  return ok === 0 && fail > 0 ? 1 : 0;
}

export interface RefreshCandlesOpts {
  pairs?: string[];
  limit?: number;
  keep_days?: number;
  log?: (msg: string) => void;
}

export interface RefreshCandlesResult {
  ok: number;
  fail: number;
  pruned: number;
}

// Чистая оркестрация (без createPool/exit) — пары идут ПАРАЛЛЕЛЬНО (klines дёшев по весу). Каждая пара
// изолирована: сбой одной не влияет на остальные. Чистка один раз, после всех, только если что-то обновилось
// (иначе при тотальном сбое не трогаем БД). Возвращает счётчики { ok, fail, pruned }.
export async function refresh_candles(opts: RefreshCandlesOpts = {}): Promise<RefreshCandlesResult> {
  const { pairs = list_pairs(), limit = LIMIT, keep_days = 45, log = () => {} } = opts;
  const results = await Promise.all(
    pairs.map(async (pair) => {
      const cfg = get_pair_cfg(pair);
      if (!cfg) {
        log(`✗ ${pair}: нет конфига пары`);
        return false;
      }
      try {
        const bars = await fetch_candles(cfg, { timeframe: '1h', limit });
        await upsert_candles(pair, '1h', bars);
        log(`✓ ${pair} 1h: ${bars.length} баров`);
        return true;
      } catch (e) {
        log(`✗ ${pair} 1h: ${(e as Error).message}`);
        return false;
      }
    }),
  );
  const ok = results.filter(Boolean).length;
  const fail = results.length - ok;
  const pruned = ok > 0 ? await prune_old_candles('1h', keep_days) : 0;
  return { ok, fail, pruned };
}

export async function main(): Promise<void> {
  const keep_days = Number(process.env['CANDLES_KEEP_DAYS']) || 45;
  createPool();
  let res: RefreshCandlesResult = { ok: 0, fail: 0, pruned: 0 };
  // try/finally: что бы ни упало — пул ВСЕГДА закрывается, иначе процесс зависнет.
  try {
    res = await refresh_candles({ keep_days, log: (m) => console.log(m) });
  } finally {
    await getPool().end();
  }
  console.log(`refresh-candles: ok=${res.ok} fail=${res.fail} pruned=${res.pruned}`);
  process.exit(exit_code(res.ok, res.fail));
}

// Авто-запуск только при прямом вызове как скрипт (не при импорте в тестах).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error('refresh-candles:', e);
    process.exit(1);
  });
}
