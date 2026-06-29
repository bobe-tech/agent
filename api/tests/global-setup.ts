// vitest globalSetup для api-тестов: один раз перед прогоном засевает ЗАкоммиченную активную строку
// params для виртуальной пары TEST/USDT с ФИКСИРОВАННЫМИ тестовыми значениями, а в teardown её удаляет.
//
// Почему коммит (а не rollback): api-тесты читают активные params ВНУТРИ своих откатываемых транзакций
// (withTestTx → BEGIN+ROLLBACK), поэтому строка должна быть видна как закоммиченная.
// Почему teardown удаляет: core-тест positions-repo.test.ts внутри своей транзакции вставляет активную
// TEST/USDT и упал бы на unique-индексе params_one_active, если бы api оставил закоммиченную активную
// TEST/USDT в общей тестовой БД. После api-прогона БД снова чиста → test:core проходит при любом порядке.
//
// Пул поднимаем через единую точку tests/db.js (createPool({ test: true }) + проверка имени тестовой БД).
import { setupTestDb } from '../../tests/db.js';
import { query, getPool } from '../../core/db.js';

const TEST_PAIR = 'TEST/USDT';

// Фиксированный config тестовой пары (значения из брифа задачи 23).
const TEST_CONFIG = {
  strategy: 'no-stop-dca',
  side_mode: 'long',
  sizes_usd: [20, 30, 50],
  max_adds: 2,
  adx_mult_threshold: 30,
  adx_mult_lo: 1,
  adx_mult_hi: 1.3,
  avg2_atr_mult: 3,
  crsi_buy: 20,
  crsi_window_hours: 3,
  high_window_hours: 24,
  crsi_rsi_period: 3,
  crsi_streak_period: 2,
  crsi_rank_period: 100,
};

// Идемпотентный сев: удаляем прежние строки TEST/USDT и вставляем одну активную с фикс. значениями.
export async function setup(): Promise<void> {
  setupTestDb();
  await query('DELETE FROM params WHERE pair = $1', [TEST_PAIR]);
  await query(
    `INSERT INTO params (pair, is_active, source, reason, config)
     VALUES ($1, true, 'seed', 'test-global-setup', $2::jsonb)`,
    [TEST_PAIR, JSON.stringify(TEST_CONFIG)],
  );
}

// Teardown: чистим закоммиченную TEST/USDT (идемпотентно) и закрываем пул процесса globalSetup.
// Это best-effort: при аварийном завершении api-прогона teardown может не выполниться, и активная
// TEST/USDT останется закоммиченной. На этот случай core-тест positions-repo.test.ts защищён
// DELETE-first перед вставкой своей TEST/USDT (см. seed_test_params там), так что test:all зелёный
// даже при остатке.
export async function teardown(): Promise<void> {
  await query('DELETE FROM params WHERE pair = $1', [TEST_PAIR]);
  await getPool().end();
}
