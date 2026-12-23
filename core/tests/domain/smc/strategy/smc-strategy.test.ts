import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { SmcStrategy } from '../../../../domain/smc/strategy/smc-strategy.js';
import type { StrategyParams } from '../../../../domain/smc/strategy/types.js';
import { FuturesExchange } from '../../../../domain/smc/exchange/futures-exchange.js';
import type { OrderBlock, FVG } from '../../../../domain/smc/zones/types.js';
import type { BosEvent } from '../../../../domain/smc/structure/types.js';
import type { SmcCandle } from '../../../../domain/smc/market/types.js';

const P: StrategyParams = {
  risk_pct: Big('0.01'), return_window_hours: 24, stop_buffer_pct: Big('0.001'),
  tp_r_multiples: [Big(1), Big(2), Big(3)], tp_fractions: [Big(1).div(3), Big(1).div(3), Big(1).div(3)],
  require_htf_trend_alignment: false, stop_mode: 'ob_edge', min_confirmations: 0,
};
const m = (ts: number, o: number, h: number, l: number, c: number, v = 1): SmcCandle =>
  ({ ts, o: Big(o), h: Big(h), l: Big(l), c: Big(c), v: Big(v) });
const shortOb = (created_ts = 0): OrderBlock => ({
  direction: 'short', top: Big(100), bottom: Big(95), ob_bar_ts: created_ts,
  swept_level_price: Big(99), sweep_ts: created_ts, impulse_pct: Big('0.02'), created_ts,
  extreme: Big(100), from_range: false, setup_type: 'order_block', confirmations: [],
});
const bosDown = (ts: number): BosEvent =>
  ({ direction: 'down', broken_price: Big(96), broken_swing_ts: ts - 900, ts, close: Big(0) });

// Открыть SHORT: зарегистрировать short-ОБ, ввести цену в зону, затем медвежий слом. entry=96, stop=100.1.
function openShort() {
  const exchange = new FuturesExchange({ start_cash: Big(10000) });
  const s = new SmcStrategy({ exchange, params: P });
  s.register_ob(shortOb(0));
  s.on_15m_bar(m(900, 97, 99, 96, 98), null);      // цена вошла в зону [95,100]
  s.on_15m_bar(m(1800, 97, 98, 95, 96), bosDown(1800)); // слом вниз → вход, entry=96
  return { exchange, s };
}

describe('SmcStrategy', () => {
  it('вход: возврат в зону + медвежий слом → SHORT нужного размера и стопа', () => {
    const { exchange } = openShort();
    const pos = exchange.position();
    expect(pos).not.toBeNull();
    expect(pos!.side).toBe('SHORT');
    expect(pos!.entry_price.eq(96)).toBe(true);
    expect(pos!.size.toNumber()).toBeCloseTo(100 / (100.1 - 96)); // risk 100 / stop_dist 4.1 ≈ 24.39
  });

  it('инвалидация: close выше верха ОБ → входа нет', () => {
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params: P });
    s.register_ob(shortOb(0));
    s.on_15m_bar(m(900, 99, 102, 98, 101), null);        // close 101 > top 100 → инвалидация
    s.on_15m_bar(m(1800, 97, 98, 95, 96), bosDown(1800)); // слом есть, но активных ОБ нет
    expect(exchange.position()).toBeNull();
  });

  it('протухание: слом позже 24ч → входа нет', () => {
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params: P });
    s.register_ob(shortOb(0));
    s.on_15m_bar(m(25 * 3600, 97, 98, 95, 96), bosDown(25 * 3600)); // > 24ч
    expect(exchange.position()).toBeNull();
  });

  it('ведение: TP1 фиксирует треть и двигает стоп в безубыток, затем БУ-стоп закрывает остаток', () => {
    const { exchange, s } = openShort();
    // бар задел TP1 (91.9), стоп (100.1) не задет → закрыта треть, стоп→96
    s.on_15m_bar(m(2700, 95, 96, 91, 92), null);
    expect(exchange.position()!.size.toNumber()).toBeCloseTo((100 / 4.1) * (2 / 3)); // остаток 2/3
    // бар задел БУ-стоп 96 (high 97) → закрытие остатка по 96, reason 'be'
    s.on_15m_bar(m(3600, 95, 97, 94, 95), null);
    expect(exchange.position()).toBeNull();
    const t = s.trades();
    expect(t).toHaveLength(1);
    expect(t[0]!.exits.at(-1)!.reason).toBe('be');
    expect(t[0]!.r_multiple.toNumber()).toBeCloseTo(1 / 3); // TP1 = 1R на трети депо
  });

  it('ведение: стоп до тейков → закрытие всего, r ≈ −1', () => {
    const { exchange, s } = openShort();
    s.on_15m_bar(m(2700, 99, 101, 98, 100), null); // high 101 ≥ stop 100.1
    expect(exchange.position()).toBeNull();
    const t = s.trades();
    expect(t[0]!.exits.at(-1)!.reason).toBe('stop');
    expect(t[0]!.r_multiple.toNumber()).toBeCloseTo(-1);
  });

  it('ведение: все три тейка 1R/2R/3R → r ≈ 2 (равные трети)', () => {
    const { s, exchange } = openShort();
    s.on_15m_bar(m(2700, 95, 96, 91.5, 92), null); // TP1 (91.9), стоп→96
    s.on_15m_bar(m(3600, 90, 91, 87.5, 88), null); // TP2 (87.8), high<96 (нет БУ-стопа)
    s.on_15m_bar(m(4500, 85, 86, 83, 84), null);   // TP3 (83.7) → остаток закрыт
    expect(exchange.position()).toBeNull(); // остаток закрыт полностью, пыли нет
    const t = s.trades();
    expect(t).toHaveLength(1);
    expect(t[0]!.exits).toHaveLength(3);
    expect(t[0]!.r_multiple.toNumber()).toBeCloseTo(2); // (1+2+3)/3
  });

  it('вход: возврат в зону + бычий слом → LONG нужного размера и стопа', () => {
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params: P });
    const longOb: OrderBlock = {
      direction: 'long', top: Big(105), bottom: Big(100), ob_bar_ts: 0,
      swept_level_price: Big(101), sweep_ts: 0, impulse_pct: Big('0.02'), created_ts: 0,
      extreme: Big(100), from_range: false, setup_type: 'order_block', confirmations: [],
    };
    const bosUp = (ts: number): BosEvent =>
      ({ direction: 'up', broken_price: Big(104), broken_swing_ts: ts - 900, ts, close: Big(0) });
    s.register_ob(longOb);
    s.on_15m_bar(m(900, 103, 104, 101, 102), null);   // цена вошла в зону [100,105], close 102 ≥ bottom
    s.on_15m_bar(m(1800, 103, 105, 102, 104), bosUp(1800)); // бычий слом → вход LONG, entry=104
    const pos = exchange.position();
    expect(pos).not.toBeNull();
    expect(pos!.side).toBe('LONG');
    expect(pos!.entry_price.eq(104)).toBe(true);
    // stop = bottom*(1-0.001)=99.9 → R=104-99.9=4.1 → size ≈ 100/4.1
    expect(pos!.size.toNumber()).toBeCloseTo(100 / 4.1);
  });

  it('выбор ОБ: при совпадении двух зон берётся самый свежий ОБ', () => {
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params: P });
    const ob1: OrderBlock = {
      direction: 'short', top: Big(100), bottom: Big(95), ob_bar_ts: 0,
      swept_level_price: Big(99), sweep_ts: 0, impulse_pct: Big('0.02'), created_ts: 0,
      extreme: Big(100), from_range: false, setup_type: 'order_block', confirmations: [],
    };
    const ob2: OrderBlock = {
      direction: 'short', top: Big(101), bottom: Big(96), ob_bar_ts: 900,
      swept_level_price: Big(100), sweep_ts: 900, impulse_pct: Big('0.02'), created_ts: 900,
      extreme: Big(101), from_range: false, setup_type: 'order_block', confirmations: [],
    };
    s.register_ob(ob1);
    s.register_ob(ob2);
    // low 96 ≤ top обоих, high 101 ≥ bottom обоих; close 99 не инвалидирует (99 ≤ 100 и ≤ 101)
    s.on_15m_bar(m(900, 99, 101, 96, 99), null);
    s.on_15m_bar(m(1800, 99, 100, 96, 98), bosDown(1800)); // слом вниз → вход по ob2 (created_ts=900)
    // доводим до стопа: стоп ob2 = 101*1.001 = 101.101 (у ob1 был бы 100.1)
    s.on_15m_bar(m(2700, 101.2, 101.5, 100, 101), null); // high 101.5 ≥ 101.101 → закрытие по стопу
    expect(exchange.position()).toBeNull();
    const t = s.trades();
    expect(t).toHaveLength(1);
    expect(t[0]!.exits.at(-1)!.reason).toBe('stop');
    expect(t[0]!.initial_stop.toNumber()).toBeCloseTo(101.101); // доказывает выбор ob2
  });

  it('фильтр тренда HTF: тренд up блокирует вход по short-ОБ (контртренд)', () => {
    const params: StrategyParams = { ...P, require_htf_trend_alignment: true };
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params });
    s.register_ob(shortOb(0));
    s.set_htf_trend('up');                             // тренд против short → вход запрещён
    s.on_15m_bar(m(900, 97, 99, 96, 98), null);       // цена вошла в зону
    s.on_15m_bar(m(1800, 97, 98, 95, 96), bosDown(1800)); // слом вниз, но контртренд
    expect(exchange.position()).toBeNull();
  });

  it('фильтр тренда HTF: тренд down разрешает вход по short-ОБ (по тренду)', () => {
    const params: StrategyParams = { ...P, require_htf_trend_alignment: true };
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params });
    s.register_ob(shortOb(0));
    s.set_htf_trend('down');                           // тренд по short → вход разрешён
    s.on_15m_bar(m(900, 97, 99, 96, 98), null);
    s.on_15m_bar(m(1800, 97, 98, 95, 96), bosDown(1800));
    expect(exchange.position()).not.toBeNull();
    expect(exchange.position()!.side).toBe('SHORT');
  });

  it('from_range зона входит против тренда HTF (освобождение от фильтра)', () => {
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params: { ...P, require_htf_trend_alignment: true } });
    s.set_htf_trend('down'); // против лонга
    const longRangeOb: OrderBlock = {
      direction: 'long', top: Big(100), bottom: Big(95), ob_bar_ts: 0,
      swept_level_price: Big(95), sweep_ts: 0, impulse_pct: Big(0), created_ts: 0,
      extreme: Big(94), from_range: true, setup_type: 'spring', confirmations: [],
    };
    s.register_ob(longRangeOb);
    s.on_15m_bar(m(900, 97, 99, 96, 98), null);           // вход в зону
    s.on_15m_bar(m(1800, 97, 100, 96, 99), { direction: 'up', broken_price: Big(97), broken_swing_ts: 900, ts: 1800, close: Big(0) });
    expect(exchange.position()).not.toBeNull(); // вошли, несмотря на тренд down (from_range)
  });

  it('стоп за свип-экстремумом: short с extreme 102 → стоп 102.102', () => {
    const params: StrategyParams = { ...P, stop_mode: 'sweep_extreme' };
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params });
    const ob: OrderBlock = { ...shortOb(0), extreme: Big(102) }; // экстремум свипа выше top 100
    s.register_ob(ob);
    s.on_15m_bar(m(900, 97, 99, 96, 98), null);           // цена вошла в зону
    s.on_15m_bar(m(1800, 97, 98, 95, 96), bosDown(1800)); // слом → вход, entry=96
    s.on_15m_bar(m(2700, 101, 103, 100, 102), null);      // high 103 ≥ 102.102 → стоп
    expect(exchange.position()).toBeNull();
    const t = s.trades();
    expect(t).toHaveLength(1);
    expect(t[0]!.exits.at(-1)!.reason).toBe('stop');
    expect(t[0]!.initial_stop.toNumber()).toBeCloseTo(102.102); // extreme 102 * 1.001
  });

  it('метаданные: сделка несёт setup_type и confirmations (+trend_aligned)', () => {
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params: P });
    s.register_ob(shortOb(0));
    s.set_htf_trend('down');                          // шорт по тренду down → trend_aligned
    s.on_15m_bar(m(900, 97, 99, 96, 98), null);       // цена вошла в зону
    s.on_15m_bar(m(1800, 97, 98, 95, 96), bosDown(1800)); // слом → вход
    s.on_15m_bar(m(2700, 99, 101, 98, 100), null);    // стоп → закрытие сделки
    const t = s.trades();
    expect(t).toHaveLength(1);
    expect(t[0]!.setup_type).toBe('order_block');
    expect(t[0]!.confirmations).not.toContain('order_block'); // базовый тип — в setup_type, не в confirmations
    expect(t[0]!.confirmations).toContain('trend_aligned');
  });

  it('конфлюенс-гейт: min_confirmations 5 → подтверждений мало → входа нет', () => {
    const params: StrategyParams = { ...P, min_confirmations: 5 };
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params });
    s.register_ob(shortOb(0));
    s.set_htf_trend('down');                          // даже с trend_aligned всего 1 доп. подтверждение
    s.on_15m_bar(m(900, 97, 99, 96, 98), null);
    s.on_15m_bar(m(1800, 97, 98, 95, 96), bosDown(1800));
    expect(exchange.position()).toBeNull();
  });

  it('FVG-конфлюенс: активный медвежий FVG для short-ОБ → тег fvg', () => {
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params: P });
    s.register_ob(shortOb(0));
    // медвежий FVG, чьё формирование пересекается с окном ОБ [sweep_ts=0 .. created_ts=0]
    const fvg: FVG = { direction: 'bear', top: Big(99), bottom: Big(97), ts_start: 0, ts_end: 900, mitigated: false };
    s.set_active_fvgs([fvg]);
    s.on_15m_bar(m(900, 97, 99, 96, 98), null);            // вход в зону
    s.on_15m_bar(m(1800, 97, 98, 95, 96), bosDown(1800));  // слом → вход
    expect(s.trades()).toHaveLength(0);                    // позиция ещё открыта (не закрыта)
    // тег виден в активной позиции только после закрытия; проверим через закрытие по TP/стопу:
    s.on_15m_bar(m(2700, 95, 96, 83, 84), null);           // проходит все TP → закрытие
    expect(s.trades()[0]!.confirmations).toContain('fvg');
  });

  it('FVG противоположной стороны (bull для short-ОБ) → тега fvg нет', () => {
    const exchange = new FuturesExchange({ start_cash: Big(10000) });
    const s = new SmcStrategy({ exchange, params: P });
    s.register_ob(shortOb(0));
    const fvg: FVG = { direction: 'bull', top: Big(99), bottom: Big(97), ts_start: 0, ts_end: 900, mitigated: false };
    s.set_active_fvgs([fvg]);
    s.on_15m_bar(m(900, 97, 99, 96, 98), null);
    s.on_15m_bar(m(1800, 97, 98, 95, 96), bosDown(1800));
    s.on_15m_bar(m(2700, 95, 96, 83, 84), null);           // закрытие
    expect(s.trades()[0]!.confirmations).not.toContain('fvg');
  });
});
