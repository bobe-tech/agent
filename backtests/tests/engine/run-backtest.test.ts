import { describe, it, expect } from 'vitest';
import { run_backtest } from '../../engine/run-backtest.js';
import type { BacktestInput } from '../../engine/types.js';
import type { Candle } from '../../../core/domain/market/types.js';
import type { NoStopDcaParams } from '../../../core/domain/strategy/no-stop-dca.js';

const PARAMS: NoStopDcaParams = {
  side_mode: 'long', sizes_usd: [20, 30, 50], max_adds: 2, adx_mult_threshold: 30,
  adx_mult_lo: 1, adx_mult_hi: 1.3, avg2_atr_mult: 3, crsi_buy: 20, crsi_window_hours: 3,
  high_window_hours: 24, crsi_rsi_period: 3, crsi_streak_period: 2, crsi_rank_period: 100,
};

// Минутки на N часов: ровный рынок (по одной минуте на час достаточно, чтобы H1 формировался).
// Цена медленно колеблется — на коротком прогреве сделок не будет (warmup), проверяем механику цикла.
function flat_minutes(hours: number, price = 2000): Candle[] {
  const out: Candle[] = [];
  for (let h = 0; h < hours; h++) {
    const ts = 3600 + h * 3600; // первый час ts=3600
    out.push({ ts, o: price, h: price, l: price, c: price, v: 1 });
  }
  return out;
}

// warmup_bars=1 — короткий прогрев: активные тики (и метрики) начинаются сразу после первого закрытого
// H1-бара, чтобы проверять механику цикла без 400 баров прогрева (дефолт = required_history стратегии).
const input = (candles: Candle[]): BacktestInput => ({
  pair: 'ETH/USDT', candles, params: PARAMS, start_balance_usd: 1000,
  spread_bps: 0, fee_bps: 0, slippage_bps: 0, csv_name: 'x.csv', csv_sha256: 'abc', warmup_bars: 1,
});

// Параметры для полного жизненного цикла позиции. Отличия от PARAMS подобраны так,
// чтобы детерминированно спровоцировать вход и усреднение на синтетическом ряду:
//  - crsi_buy=40 — умеренный порог: при провале CRSI уходит к 0, при отскоке возвращается >40 (кроссинг вверх);
//  - crsi_window_hours=6 — окно crsi_min покрывает несколько предыдущих часовых тиков (1 тик/час), удерживая память о провале;
//  - sizes_usd=[50,80,120] — щедрые размеры (OPEN 50$, avg1 80$), чтобы PnL и агрегаты были заметны;
//  - max_adds=2 — разрешаем хотя бы одно усреднение.
// Издержки нулевые (см. input ниже) — чистый детерминированный PnL.
const PARAMS_LIFECYCLE: NoStopDcaParams = {
  side_mode: 'long', sizes_usd: [50, 80, 120], max_adds: 2, adx_mult_threshold: 30,
  adx_mult_lo: 1, adx_mult_hi: 1.3, avg2_atr_mult: 3, crsi_buy: 40, crsi_window_hours: 6,
  high_window_hours: 24, crsi_rsi_period: 3, crsi_streak_period: 2, crsi_rank_period: 100,
};

const lifecycle_input = (candles: Candle[]): BacktestInput => ({
  pair: 'ETH/USDT', candles, params: PARAMS_LIFECYCLE, start_balance_usd: 1000,
  spread_bps: 0, fee_bps: 0, slippage_bps: 0, csv_name: 'lifecycle.csv', csv_sha256: 'def',
});

// Минутный ряд (1 репрезентативная минута на час, как flat_minutes), прогоняющий ПОЛНЫЙ цикл позиции:
// длинный ровный прогрев → провал (CRSI<crsi_buy, просадка от high_24h) → отскок (CRSI-кроссинг → OPEN) →
// повторный провал ниже средней (HOLD: нет кроссинга) → второй отскок (CRSI-кроссинг → ADD) →
// мощное ралли (тейк-профит → CLOSE, high_24h обновляется, повторного входа нет) → хвост без позиции.
function lifecycle_minutes(): Candle[] {
  const out: Candle[] = [];
  const base_price = 2000;
  let h = 0;
  const push = (price: number): void => {
    out.push({ ts: 3600 + h * 3600, o: price, h: price, l: price, c: price, v: 1 });
    h++;
  };
  // Прогрев ~430ч ровного рынка: индикаторы (hv/dv/adx/crsi) успевают «созреть».
  for (let i = 0; i < 430; i++) push(base_price);
  // Резкое снижение: CRSI падает к 0, растёт просадка от high_24h (=2000).
  for (const p of [1980, 1950, 1910, 1870, 1850]) push(p);
  push(1865); // отскок #1 → CRSI кроссит вверх через 40 → OPEN_LONG @1865 (цена всё ещё ниже 2000)
  push(1840); // снова вниз: CRSI<40 без кроссинга, цена ниже средней → HOLD (нет тейк-профита)
  push(1820); // ещё ниже → HOLD
  push(1845); // отскок #2 → CRSI кроссит вверх → ADD avg1 @1845 (просадка от средней ≥ порога)
  push(2100); // ралли → bid ≥ тейк-профит цели → CLOSE; high_24h=2100 → повторного входа нет
  for (let i = 0; i < 4; i++) push(2100); // хвост: позиции нет, in_market=false, equity стабильна
  return out;
}

describe('run_backtest', () => {
  it('на прогрев (мало баров, ровный рынок) сделок нет, equity = стартовому балансу', async () => {
    const res = await run_backtest(input(flat_minutes(30)));
    expect(res.positions).toHaveLength(0);
    expect(res.ticks.length).toBeGreaterThan(0);
    // на ровном рынке без позиций equity = USDT-баланс = старт
    expect(res.ticks.at(-1)!.equity_usd).toBeCloseTo(1000);
    expect(res.ticks.every((t) => t.action === 'HOLD')).toBe(true);
    expect(res.run.candles_count).toBe(30);
    expect(res.run.range_from).toBe(3600);
  });

  it('первый тик происходит только при наличии хотя бы одного закрытого H1-бара', async () => {
    const res = await run_backtest(input(flat_minutes(2)));
    // 2 часовые свечи → после 1-й бар формирующийся (skip), после 2-й есть 1 закрытый → 1 тик
    expect(res.ticks).toHaveLength(1);
  });

  it('прогоняет полный жизненный цикл позиции OPEN→ADD→CLOSE и сводит сквозные инварианты', async () => {
    // Сквозной шов «минута → run_trade_tick → memory save/load → equity → метрики» как ЕДИНОЕ ЦЕЛОЕ:
    // синтетический ряд реально открывает, усредняет и закрывает позицию в плюс.
    const res = await run_backtest(lifecycle_input(lifecycle_minutes()));

    // --- Ровно одна ЗАКРЫТАЯ позиция в плюс ---
    expect(res.positions).toHaveLength(1);
    const pos = res.positions[0]!;
    expect(pos.status).toBe('completed');
    expect(pos.realized_pnl_usd).not.toBeNull();
    expect(pos.realized_pnl_usd!).toBeGreaterThan(0);
    expect(pos.realized_pnl_usd!).toBeCloseTo(17.3572, 3); // детерминированный чистый PnL (издержки = 0)

    // --- Ордера позиции: open + add + close, все исполнены, цены осмысленны ---
    const open_order = pos.orders.find((o) => o.action === 'open');
    const add_order = pos.orders.find((o) => o.action === 'add');
    const close_order = pos.orders.find((o) => o.action === 'close');
    expect(open_order?.status).toBe('filled');
    expect(add_order?.status).toBe('filled');
    expect(close_order?.status).toBe('filled');
    expect(open_order!.filled_price).toBe(1865);
    expect(add_order!.filled_price).toBe(1845);
    expect(close_order!.filled_price).toBe(2100);
    // Средняя цена входа — между ценами двух входов (взвешенно), закрытие выше средней.
    expect(pos.opened_price!).toBeGreaterThan(1845);
    expect(pos.opened_price!).toBeLessThan(1865);
    expect(pos.opened_price!).toBeCloseTo(1852.6413, 3);
    expect(pos.closed_price!).toBe(2100);

    // --- Стретч-цель: усреднение состоялось ---
    const filled_entries = pos.orders.filter((o) => (o.action === 'open' || o.action === 'add') && o.status === 'filled');
    expect(filled_entries).toHaveLength(2); // open + 1 add → adds_count = 1
    expect(res.metrics.avg_adds).toBeGreaterThanOrEqual(1);

    // --- Метрики сделок ---
    expect(res.metrics.trades_total).toBe(1);
    expect(res.metrics.trades_won).toBe(1);
    expect(res.metrics.win_rate_pct).toBe(100);

    // --- Equity ≈ старт + сумма realized закрытых позиций (на ровном хвосте base=0, остаток только USDT) ---
    const final_equity = res.ticks.at(-1)!.equity_usd;
    expect(final_equity).toBeCloseTo(1000 + pos.realized_pnl_usd!, 6);

    // --- in_market переключился true (во время позиции) и обратно false (после CLOSE) ---
    expect(res.ticks.some((t) => t.in_market)).toBe(true);
    expect(res.ticks.at(-1)!.in_market).toBe(false);
    // Конкретный переход: на тике OPEN — in_market=true, на тике CLOSE — уже false (позиция закрыта).
    const open_tick = res.ticks.find((t) => t.action === 'OPEN_LONG');
    const add_tick = res.ticks.find((t) => t.action === 'ADD');
    const close_tick = res.ticks.find((t) => t.action === 'CLOSE');
    expect(open_tick?.in_market).toBe(true);
    expect(add_tick?.in_market).toBe(true);
    expect(close_tick?.in_market).toBe(false);
  });
});
