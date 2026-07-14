import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { withTx } from '../../../tests/db.js';
import { ensureSmcParams, writeSmcTrades } from '../../persistence/smc-writer.js';
import type { Trade } from '../../../core/domain/smc/strategy/types.js';
import { listPositions } from '../../../api/src/repositories/positions.js';
import { listOrders } from '../../../api/src/repositories/orders.js';

const PAIR = 'ETH/USDT';

// Синтетическая SHORT-сделка с двумя выходами (tp + be).
// opened_size = 1.0, entry 2000 → opened_amount = 2000.
// closed_amount = 1950*0.5 + 2000*0.5 = 1975; pnl (SHORT) = 2000 - 1975 = 25; pnl% = 25/2000*100 = 1.25.
function make_short_trade(): Trade {
  return {
    side: 'SHORT',
    entry_ts: 1_700_000_000,
    entry_price: Big('2000'),
    initial_stop: Big('2050'),
    tp_prices: [Big('1950')],
    exits: [
      { ts: 1_700_000_600, price: Big('1950'), size: Big('0.5'), reason: 'tp' },
      { ts: 1_700_001_200, price: Big('2000'), size: Big('0.5'), reason: 'be' },
    ],
    pnl_usd: Big('25'),
    r_multiple: Big('0.5'),
    closed_ts: 1_700_001_200,
    setup_type: 'order_block',
    confirmations: ['order_block'],
  };
}

describe('smc-writer: запись SMC-сделок в БД и чтение через api-репозитории', () => {
  it('пишет позицию SHORT + ордера open/close, читается назад; агрегаты сходятся', async () => {
    await withTx(async () => {
      const version = await ensureSmcParams(PAIR, {
        strategy: 'smc',
        side_mode: 'both',
        deposit_usd: 10000,
        stop_mode: 'sweep_extreme',
      });
      expect(typeof version).toBe('number');

      await writeSmcTrades(PAIR, version, [make_short_trade()]);

      // Читаем позицию назад через api-репозиторий.
      const positions = await listPositions({ pair: PAIR, status: 'completed' });
      expect(positions).toHaveLength(1);
      const p = positions[0]!;
      expect(p.side).toBe('SHORT');
      expect(p.status).toBe('completed');
      expect(Big(p.opened_size!).eq('1')).toBe(true);
      expect(Big(p.opened_amount!).eq('2000')).toBe(true);
      expect(Big(p.opened_price!).eq('2000')).toBe(true);
      expect(Big(p.closed_amount!).eq('1975')).toBe(true);
      expect(Big(p.closed_price!).eq('1975')).toBe(true);
      expect(Big(p.realized_pnl_usd!).eq('25')).toBe(true);
      expect(Big(p.realized_pnl_pct!).eq('1.25')).toBe(true);
      expect(p.reason).toBe('SMC tp/be');
      expect(p.params_version).toBe(version);
      // DCA-реликты не заполняются.
      expect(p.regime_at_entry).toBeNull();
      expect(p.expected_move_pct).toBeNull();

      // Ордера: 1 open + 2 close.
      const orders = await listOrders({ position_id: p.id });
      expect(orders).toHaveLength(3);
      const opens = orders.filter((o) => o.action === 'open');
      const closes = orders.filter((o) => o.action === 'close');
      expect(opens).toHaveLength(1);
      expect(closes).toHaveLength(2);

      const open = opens[0]!;
      expect(open.side).toBe('SHORT');
      expect(open.status).toBe('completed');
      expect(Big(open.filled_size!).eq('1')).toBe(true);
      expect(Big(open.filled_amount!).eq('2000')).toBe(true);
      expect(Big(open.filled_price!).eq('2000')).toBe(true);

      // Сумма закрытий сходится с closed_amount позиции.
      const close_sum = closes.reduce((acc, o) => acc.plus(Big(o.filled_amount!)), Big(0));
      expect(close_sum.eq('1975')).toBe(true);
      // Причины выходов проброшены в ордера.
      expect(closes.map((o) => o.reason).sort()).toEqual(['be', 'tp']);
    });
  });

  it('ensureSmcParams идемпотентен: второй SMC-вызов переиспользует active-строку', async () => {
    await withTx(async () => {
      const v1 = await ensureSmcParams(PAIR, { strategy: 'smc', deposit_usd: 10000 });
      const v2 = await ensureSmcParams(PAIR, { strategy: 'smc', deposit_usd: 10000 });
      expect(v2).toBe(v1);

      const { query } = await import('../../../core/db.js');
      const { rows } = await query<{ n: string }>(
        'SELECT count(*)::text AS n FROM params WHERE pair = $1 AND is_active',
        [PAIR],
      );
      expect(rows[0]!.n).toBe('1');
    });
  });

  it('ensureSmcParams создаёт СВОЙ SMC-ряд, деактивируя прежний легаси DCA', async () => {
    await withTx(async () => {
      const { query } = await import('../../../core/db.js');
      // Сначала кладём легаси DCA как активный ряд для пары.
      await query('UPDATE params SET is_active = false WHERE pair = $1 AND is_active', [PAIR]);
      const dca = await query<{ version: number }>(
        `INSERT INTO params (pair, is_active, source, config)
         VALUES ($1, true, 'seed', '{"strategy":"no-stop-dca","sizes_usd":[20,30,50],"side_mode":"both"}'::jsonb)
         RETURNING version`,
        [PAIR],
      );
      const dca_version = dca.rows[0]!.version;

      // SMC-прогон должен создать НОВЫЙ активный ряд, деактивировав DCA.
      const smc_version = await ensureSmcParams(PAIR, {
        strategy: 'smc',
        side_mode: 'both',
        deposit_usd: 10000,
      });
      expect(smc_version).not.toBe(dca_version);

      // Ровно один активный ряд — и это SMC с deposit_usd.
      const active = await query<{ version: number; config: { strategy?: string; deposit_usd?: number } }>(
        'SELECT version, config FROM params WHERE pair = $1 AND is_active',
        [PAIR],
      );
      expect(active.rows).toHaveLength(1);
      expect(active.rows[0]!.version).toBe(smc_version);
      expect(active.rows[0]!.config.strategy).toBe('smc');
      expect(active.rows[0]!.config.deposit_usd).toBe(10000);

      // Прежний DCA-ряд деактивирован.
      const dca_now = await query<{ is_active: boolean }>(
        'SELECT is_active FROM params WHERE version = $1',
        [dca_version],
      );
      expect(dca_now.rows[0]!.is_active).toBe(false);
    });
  });
});
