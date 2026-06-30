import { query, transaction } from '../../core/infra/persistence/db.js';
import { adds_count, order_ts } from '../../core/domain/trading/position.js';
import type { BacktestResult, TickPoint } from '../engine/types.js';

const TICK_CHUNK = 500; // строк на один multi-row INSERT в backtest_ticks

// Пишет один прогон в 4 таблицы (backtests + позиции + ордера + тики) в ОДНОЙ транзакции.
// Возвращает id строки backtests. Доменные id ордеров заменяются на IDENTITY БД.
// ВАЖНО: используем transaction() (BEGIN/COMMIT в проде; реентерабельна — внутри тестового
// withTransaction переиспользует клиент без вложенного BEGIN), НЕ withTransaction (тот всегда
// делает ROLLBACK — в проде writer не сохранил бы ничего). Паритет с боевым save_position.
export async function write_backtest(result: BacktestResult): Promise<number> {
  return transaction(async () => {
    const r = result.run;
    const m = result.metrics;
    const { rows } = await query<{ id: string }>(
      `INSERT INTO backtests
         (pair, cadence, csv_name, csv_sha256, candles_count, range_from, range_to,
          warmup_bars, active_from,
          spread_bps, fee_bps, slippage_bps, start_balance_usd, params,
          pnl_usd, pnl_pct, return_on_peak_pct, max_drawdown_pct, max_drawdown_usd,
          trades_total, trades_won, win_rate_pct, avg_trade_pnl_usd, worst_trade_pnl_usd,
          avg_adds, avg_hold_hours, max_hold_hours, time_in_market_pct, max_capital_used_usd,
          sharpe, sortino, apr_pct, duration_ms)
       VALUES ($1,$2,$3,$4,$5,to_timestamp($6),to_timestamp($7),
               $8, CASE WHEN $9::bigint = 0 THEN NULL ELSE to_timestamp($9) END,
               $10,$11,$12,$13,$14::jsonb,
               $15,$16,$17,$18,$19,
               $20,$21,$22,$23,$24,
               $25,$26,$27,$28,$29,
               $30,$31,$32,$33)
       RETURNING id`,
      [
        r.pair, r.cadence, r.csv_name, r.csv_sha256, r.candles_count, r.range_from, r.range_to,
        r.warmup_bars, r.active_from,
        r.spread_bps, r.fee_bps, r.slippage_bps, r.start_balance_usd, JSON.stringify(r.params),
        m.pnl_usd, m.pnl_pct, m.return_on_peak_pct, m.max_drawdown_pct, m.max_drawdown_usd,
        m.trades_total, m.trades_won, m.win_rate_pct, m.avg_trade_pnl_usd, m.worst_trade_pnl_usd,
        m.avg_adds, m.avg_hold_hours, m.max_hold_hours, m.time_in_market_pct, m.max_capital_used_usd,
        m.sharpe, m.sortino, m.apr_pct, r.duration_ms,
      ],
    );
    const backtest_id = Number(rows[0]!.id);

    for (const p of result.positions) {
      const open_ts = order_ts(p.orders, 'open');
      const close_ts = order_ts(p.orders, 'close');
      const { rows: prow } = await query<{ id: string }>(
        `INSERT INTO backtest_positions
           (backtest_id, pair, side, status, opened_size, opened_amount, opened_price,
            closed_size, closed_amount, closed_price, realized_pnl_usd, realized_pnl_pct,
            adds_count, opened_at, closed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
                 CASE WHEN $14::bigint IS NULL THEN NULL ELSE to_timestamp($14) END,
                 CASE WHEN $15::bigint IS NULL THEN NULL ELSE to_timestamp($15) END)
         RETURNING id`,
        [
          backtest_id, p.pair, p.side, p.status, p.opened_size, p.opened_amount, p.opened_price,
          p.closed_size, p.closed_amount, p.closed_price, p.realized_pnl_usd, p.realized_pnl_pct,
          adds_count(p.orders), open_ts, close_ts,
        ],
      );
      const position_id = Number(prow[0]!.id);

      for (const o of p.orders) {
        await query(
          `INSERT INTO backtest_orders
             (backtest_id, position_id, pair, side, action, status,
              requested_size, requested_amount, requested_price,
              filled_size, filled_amount, filled_price, ts)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,to_timestamp($13))`,
          [
            backtest_id, position_id, p.pair, p.side, o.action, o.status,
            o.requested_size, o.requested_amount, o.requested_price,
            o.filled_size, o.filled_amount, o.filled_price, o.ts,
          ],
        );
      }
    }

    await insert_ticks(backtest_id, result.ticks);
    return backtest_id;
  });
}

// Тики пишем батчами (multi-row INSERT) — построчный INSERT на сотнях тысяч точек недопустим по скорости.
async function insert_ticks(backtest_id: number, ticks: TickPoint[]): Promise<void> {
  for (let start = 0; start < ticks.length; start += TICK_CHUNK) {
    const chunk = ticks.slice(start, start + TICK_CHUNK);
    const values: string[] = [];
    const params: unknown[] = [];
    let i = 1;
    for (const t of chunk) {
      values.push(
        `($${i++},to_timestamp($${i++}),$${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++},$${i++})`,
      );
      params.push(
        backtest_id, t.ts, t.action, t.equity_usd, t.mark, t.in_market, t.capital_used_usd,
        t.crsi, t.hv, t.dv, t.adx_mult, t.live_close, t.high_24h,
      );
    }
    await query(
      `INSERT INTO backtest_ticks
         (backtest_id, ts, action, equity_usd, mark, in_market, capital_used_usd,
          crsi, hv, dv, adx_mult, live_close, high_24h)
       VALUES ${values.join(',')}`,
      params,
    );
  }
}
