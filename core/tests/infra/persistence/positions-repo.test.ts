import { describe, it, expect } from 'vitest';
import { createPool, withTransaction, query } from '../../../infra/persistence/db.js';
import { save_position, load_position } from '../../../infra/persistence/positions-repo.js';
import { load_crsi_samples } from '../../../infra/persistence/decision-journal.js';
import { apply_fill, recompute_aggregates } from '../../../domain/trading/position.js';
import type { DomainPosition, DomainOrder } from '../../../domain/trading/types.js';

// Тесты требуют тестовую БД (DB_TEST_*). Пул создаём в тестовом режиме ДО первого
// обращения к withTransaction (иначе getPool() поднимет прод-конфиг по умолчанию).
createPool({ test: true });

// Засев активной версии параметров для виртуальной пары TEST/USDT внутри транзакции теста
// (нужен из-за FK positions.params_version → params.version). Возвращает version.
// DELETE-first: убираем возможный закоммиченный остаток активной TEST/USDT (например, от
// прерванного api-прогона, чей teardown в global-setup.ts — best-effort), иначе вставка ниже
// упала бы на unique-индексе params_one_active. DELETE идёт в той же rollback-транзакции теста,
// поэтому при ROLLBACK ничего не теряется, но во время теста конфликт снят.
async function seed_test_params(): Promise<number> {
  await query(`DELETE FROM params WHERE pair = 'TEST/USDT'`);
  const { rows } = await query<{ version: number }>(
    `INSERT INTO params (pair, is_active, source, config)
     VALUES ($1, true, 'seed', $2::jsonb) RETURNING version`,
    ['TEST/USDT', JSON.stringify({ sizes_usd: [100, 200, 400], max_adds: 2 })],
  );
  return rows[0]!.version;
}

// Каждый тест — в откатываемой транзакции (withTransaction = BEGIN+ROLLBACK).
describe('positions-repo', () => {
  it('сохраняет открытие и читает обратно', async () => {
    await withTransaction(async () => {
      await seed_test_params();
      const base: DomainPosition = {
        pair: 'TEST/USDT', side: 'LONG', status: 'active',
        orders: [{ id: 'o1', action: 'open', status: 'pending', requested_size: null, requested_amount: 100,
          requested_price: 100, filled_size: null, filled_amount: null, filled_price: null, ts: 0 }],
        opened_size: 0, opened_amount: 0, opened_price: null, closed_size: null, closed_amount: null,
        closed_price: null, realized_pnl_usd: null, realized_pnl_pct: null, error: false,
      };
      const filled = apply_fill(base, 'o1', { filled_size: 1, filled_amount: 100, filled_price: 100 });

      const saved = await save_position(filled);
      // save_position обязан вернуть позицию с реальным id из таблицы positions (Important Задачи 7).
      expect(saved.id).toBeTruthy();

      const loaded = await load_position('TEST/USDT');
      expect(loaded).not.toBeNull();
      expect(loaded!.id).toBeTruthy();
      expect(loaded!.opened_size).toBeCloseTo(1, 6);
      expect(loaded!.opened_amount).toBeCloseTo(100, 6);
      expect(loaded!.opened_price).toBeCloseTo(100, 6);
      expect(loaded!.orders).toHaveLength(1);
      expect(loaded!.orders[0]!.status).toBe('filled');
    });
  });

  it('паритет агрегатов: домен (big.js) == persisted (SQL) на open+add+close', async () => {
    await withTransaction(async () => {
      await seed_test_params();
      // Две ноги входа (open+add) и полный выход (close) — все три исполнены через apply_fill.
      const base: DomainPosition = {
        pair: 'TEST/USDT', side: 'LONG', status: 'active',
        orders: [
          { id: 'o1', action: 'open', status: 'pending', requested_size: null, requested_amount: 100,
            requested_price: 100, filled_size: null, filled_amount: null, filled_price: null, ts: 0 },
          { id: 'o2', action: 'add', status: 'pending', requested_size: null, requested_amount: 80,
            requested_price: 80, filled_size: null, filled_amount: null, filled_price: null, ts: 1 },
          { id: 'o3', action: 'close', status: 'pending', requested_size: null, requested_amount: null,
            requested_price: 200, filled_size: null, filled_amount: null, filled_price: null, ts: 2 },
        ],
        opened_size: 0, opened_amount: 0, opened_price: null, closed_size: null, closed_amount: null,
        closed_price: null, realized_pnl_usd: null, realized_pnl_pct: null, error: false,
      };
      let pos = apply_fill(base, 'o1', { filled_size: 1, filled_amount: 100, filled_price: 100 });
      pos = apply_fill(pos, 'o2', { filled_size: 1, filled_amount: 80, filled_price: 80 });
      pos = apply_fill(pos, 'o3', { filled_size: 2, filled_amount: 240, filled_price: 120 });

      // Эталон считает домен (big.js); save_position пересчитывает те же агрегаты в SQL.
      const domain = recompute_aggregates(pos);
      expect(domain.status).toBe('completed');
      const saved = await save_position(pos);

      // Паритет двух источников правды (numeric из pg уже приведён к number в map_position_row).
      expect(saved.opened_size).toBeCloseTo(domain.opened_size, 6);
      expect(saved.opened_amount).toBeCloseTo(domain.opened_amount, 6);
      expect(saved.opened_price!).toBeCloseTo(domain.opened_price!, 6);
      expect(saved.closed_size!).toBeCloseTo(domain.closed_size!, 6);
      expect(saved.closed_amount!).toBeCloseTo(domain.closed_amount!, 6);
      expect(saved.closed_price!).toBeCloseTo(domain.closed_price!, 6);
      expect(saved.realized_pnl_usd!).toBeCloseTo(domain.realized_pnl_usd!, 6);
      expect(saved.realized_pnl_pct!).toBeCloseTo(domain.realized_pnl_pct!, 6);
    });
  });

  it('дедуп ордеров при ADD: повторный save_position возвращённого объекта не задваивает', async () => {
    await withTransaction(async () => {
      await seed_test_params();
      const base: DomainPosition = {
        pair: 'TEST/USDT', side: 'LONG', status: 'active',
        orders: [{ id: 'o1', action: 'open', status: 'pending', requested_size: null, requested_amount: 100,
          requested_price: 100, filled_size: null, filled_amount: null, filled_price: null, ts: 0 }],
        opened_size: 0, opened_amount: 0, opened_price: null, closed_size: null, closed_amount: null,
        closed_price: null, realized_pnl_usd: null, realized_pnl_pct: null, error: false,
      };
      const filled = apply_fill(base, 'o1', { filled_size: 1, filled_amount: 100, filled_price: 100 });

      // Первый save: получаем позицию с РЕАЛЬНЫМИ id ордеров из БД.
      const saved1 = await save_position(filled);
      expect(saved1.orders).toHaveLength(1);

      // Используем ВОЗВРАЩЁННЫЙ объект (контракт) и добавляем новую ногу add со свежим order_id.
      const add_order: DomainOrder = { id: 'add-2', action: 'add', status: 'pending', requested_size: null,
        requested_amount: 80, requested_price: 80, filled_size: null, filled_amount: null, filled_price: null, ts: 1 };
      const with_add: DomainPosition = { ...saved1, orders: [...saved1.orders, add_order] };
      const filled_add = apply_fill(with_add, 'add-2', { filled_size: 1, filled_amount: 80, filled_price: 80 });
      await save_position(filled_add);

      // В БД ровно 2 ордера: open не задвоен, add добавлен один раз.
      const loaded = await load_position('TEST/USDT');
      expect(loaded).not.toBeNull();
      expect(loaded!.orders).toHaveLength(2);
      expect(loaded!.orders.filter((o) => o.action === 'open')).toHaveLength(1);
      expect(loaded!.orders.filter((o) => o.action === 'add')).toHaveLength(1);
      // Агрегаты соответствуют двум ногам входа.
      expect(loaded!.opened_size).toBeCloseTo(2, 6);
      expect(loaded!.opened_amount).toBeCloseTo(180, 6);
      expect(loaded!.opened_price!).toBeCloseTo(90, 6);
    });
  });

  it('load_crsi_samples возвращает живые отсчёты CRSI из журнала в окне', async () => {
    await withTransaction(async () => {
      const now = 2_000_000_000; // фиксированный UTC-момент теста
      // Три записи: одна вне окна 3ч (старая) и две внутри.
      const rows: Array<{ ts: number; crsi: number }> = [
        { ts: now - 5 * 3600, crsi: 10 }, // вне окна 3ч
        { ts: now - 2 * 3600, crsi: 40 },
        { ts: now - 1 * 3600, crsi: 15 },
      ];
      for (const r of rows) {
        await query(
          `INSERT INTO decisions (pair, ts, action, reason, features, bid, ask, position_id)
           VALUES ($1, to_timestamp($2), 'HOLD', 'тест', $3::jsonb, NULL, NULL, NULL)`,
          ['TEST/USDT', r.ts, JSON.stringify({ crsi: r.crsi })],
        );
      }
      const samples = await load_crsi_samples('TEST/USDT', 3, now);
      expect(samples).toHaveLength(2);
      expect(samples.map((s) => s.crsi)).toEqual([40, 15]); // отсортированы по ts по возрастанию
      expect(samples[0]!.ts).toBe(now - 2 * 3600);
    });
  });

  it('load_crsi_samples отсекает будущие отсчёты (ts > now)', async () => {
    await withTransaction(async () => {
      const now = 2_000_000_000; // фиксированный UTC-момент теста
      // Две записи: одна в прошлом (в пределах окна) и одна в будущем (позже now).
      const rows: Array<{ ts: number; crsi: number }> = [
        { ts: now - 1 * 3600, crsi: 25 }, // прошлый отсчёт в окне
        { ts: now + 3600, crsi: 99 }, // будущий отсчёт — должен быть исключён
      ];
      for (const r of rows) {
        await query(
          `INSERT INTO decisions (pair, ts, action, reason, features, bid, ask, position_id)
           VALUES ($1, to_timestamp($2), 'HOLD', 'тест', $3::jsonb, NULL, NULL, NULL)`,
          ['TEST/USDT', r.ts, JSON.stringify({ crsi: r.crsi })],
        );
      }
      const samples = await load_crsi_samples('TEST/USDT', 3, now);
      // Вернуться должен ТОЛЬКО прошлый отсчёт; будущий (crsi 99) отсечён верхней границей окна.
      expect(samples).toHaveLength(1);
      expect(samples.map((s) => s.crsi)).toEqual([25]);
      expect(samples[0]!.ts).toBe(now - 1 * 3600);
    });
  });
});
