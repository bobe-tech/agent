// Запись результатов SMC-бэктеста в БД (таблицы positions/orders), чтобы существующий api/front
// показывал SMC-сделки наравне с DCA. Всё денежное — Big.js → строки для numeric (без float).
import Big from 'big.js';
import { query, transaction } from '../../core/db.js';
import type { Trade } from '../../core/domain/smc/strategy/types.js';

// Big → строка для numeric(38,18): ровно 18 знаков после запятой (целая часть ≤ 20 цифр — влезает).
function num18(x: Big): string {
  return x.toFixed(18);
}

// Big → строка для numeric(12,6): ровно 6 знаков (для realized_pnl_pct).
function num6(x: Big): string {
  return x.toFixed(6);
}

// Обеспечить активную строку params для пары с SMC-конфигом (config должен содержать
// strategy:'smc', side_mode:'both', deposit_usd:number и сами параметры прогона).
// SMC создаёт СОБСТВЕННЫЙ активный ряд параметров (не переиспользует легаси DCA):
//   - есть активная строка И она уже SMC (config.strategy === 'smc') → переиспользуем её version;
//   - иначе в ОДНОЙ транзакции деактивируем прежнюю (DCA/др.) и вставляем новую SMC-строку.
// Учитывает unique-индекс params_one_active (одна активная строка на пару) — деактивация
// прежней активной строки перед вставкой новой обязательна.
export async function ensureSmcParams(pair: string, config: Record<string, unknown>): Promise<number> {
  const existing = await query<{ version: number; config: { strategy?: string } }>(
    'SELECT version, config FROM params WHERE pair = $1 AND is_active LIMIT 1',
    [pair],
  );
  // Активная строка уже SMC — переиспользуем (идемпотентность повторных прогонов).
  if (existing.rows.length > 0 && existing.rows[0]!.config?.strategy === 'smc') {
    return existing.rows[0]!.version;
  }

  // Иначе — деактивируем прежнюю активную (легаси DCA/др.) и вставляем новую SMC-строку в одной транзакции.
  let version = 0;
  await transaction(async () => {
    await query('UPDATE params SET is_active = false WHERE pair = $1 AND is_active', [pair]);
    const inserted = await query<{ version: number }>(
      `INSERT INTO params (pair, is_active, source, config)
       VALUES ($1, true, 'seed', $2::jsonb)
       RETURNING version`,
      [pair, JSON.stringify(config)],
    );
    version = inserted.rows[0]!.version;
  });
  return version;
}

// Записать SMC-сделки как позиции + ордера в ОДНОЙ транзакции.
// Каждая сделка → одна completed-позиция (side LONG/SHORT) + ордера: один 'open' и по одному 'close' на каждый выход.
// transaction() из core/db.js сам разруливает вложенность: внутри теста (withTransaction) участвует в его
// откатываемой транзакции, в бою — открывает свою (BEGIN/COMMIT, ROLLBACK при ошибке).
export async function writeSmcTrades(pair: string, params_version: number, trades: Trade[]): Promise<void> {
  await transaction(async () => {
    for (const t of trades) {
      // Агрегаты (Big): исходный размер позиции = сумма размеров всех выходов.
      const opened_size = t.exits.reduce((acc, e) => acc.plus(e.size), Big(0));
      const opened_price = t.entry_price;
      const opened_amount = opened_size.times(opened_price);

      const closed_size = opened_size;
      const closed_amount = t.exits.reduce((acc, e) => acc.plus(e.size.times(e.price)), Big(0));
      const closed_price = closed_size.eq(0) ? Big(0) : closed_amount.div(closed_size);

      const realized_pnl_usd = t.pnl_usd;
      const realized_pnl_pct = opened_amount.eq(0)
        ? Big(0)
        : realized_pnl_usd.div(opened_amount).times(100);

      // Краткая сводка выходов, напр. 'SMC tp/be'.
      const reason = 'SMC ' + t.exits.map((e) => e.reason).join('/');

      // DCA-реликты (regime_at_entry/features_at_entry/expected_move_pct) остаются NULL.
      const pos = await query<{ id: string }>(
        `INSERT INTO positions
           (pair, side, status, created_at, status_at,
            opened_size, opened_amount, opened_price,
            closed_size, closed_amount, closed_price,
            realized_pnl_usd, realized_pnl_pct, reason, params_version)
         VALUES ($1, $2, 'completed', to_timestamp($3), to_timestamp($4),
            $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id`,
        [
          pair, t.side, t.entry_ts, t.closed_ts,
          num18(opened_size), num18(opened_amount), num18(opened_price),
          num18(closed_size), num18(closed_amount), num18(closed_price),
          num18(realized_pnl_usd), num6(realized_pnl_pct), reason, params_version,
        ],
      );
      const position_id = pos.rows[0]!.id;

      // Ордер открытия позиции.
      await query(
        `INSERT INTO orders
           (position_id, pair, side, action, status, created_at, status_at,
            filled_size, filled_amount, filled_price, params_version)
         VALUES ($1, $2, $3, 'open', 'completed', to_timestamp($4), to_timestamp($4),
            $5, $6, $7, $8)`,
        [
          position_id, pair, t.side, t.entry_ts,
          num18(opened_size), num18(opened_amount), num18(opened_price), params_version,
        ],
      );

      // По ордеру закрытия на каждый выход (tp/stop/be).
      for (const e of t.exits) {
        const filled_amount = e.size.times(e.price);
        await query(
          `INSERT INTO orders
             (position_id, pair, side, action, status, created_at, status_at,
              filled_size, filled_amount, filled_price, reason, params_version)
           VALUES ($1, $2, $3, 'close', 'completed', to_timestamp($4), to_timestamp($4),
              $5, $6, $7, $8, $9)`,
          [
            position_id, pair, t.side, e.ts,
            num18(e.size), num18(filled_amount), num18(e.price), e.reason, params_version,
          ],
        );
      }
    }
  });
}
