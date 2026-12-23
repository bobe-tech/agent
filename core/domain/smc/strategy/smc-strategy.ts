import Big from 'big.js';
import type { SmcCandle } from '../market/types.js';
import type { BosEvent, Trend } from '../structure/types.js';
import type { OrderBlock, FVG } from '../zones/types.js';
import type { FuturesExchange } from '../exchange/futures-exchange.js';
import type { Side } from '../exchange/types.js';
import type { Dec } from '../decimal.js';
import { position_size_base } from '../sizing.js';
import type { StrategyParams, Trade, TradeExit } from './types.js';

interface ActiveOb { ob: OrderBlock; entered: boolean; expiry_ts: number; }

interface TradePlan {
  side: Side;
  entry_ts: number;
  entry_price: Dec;
  initial_stop: Dec;
  stop: Dec;
  be_moved: boolean;
  tp_prices: Dec[];
  tp_filled: boolean[];
  size: Dec;
  remaining: Dec;
  risk_usd: Dec;
  realized: Dec;
  entry_fee: Dec;
  exits: TradeExit[];
  setup_type: string;
  confirmations: string[];
}

export interface SmcStrategyDeps { exchange: FuturesExchange; params: StrategyParams; }

// Стейт-машина сетапа ②: возврат цены в ОБ → слом 15м в сторону ОБ → вход → стоп/3 фиксации.
// Одна позиция за раз. bos подаётся снаружи (детектор структуры 15м — в бэктесте).
export class SmcStrategy {
  private readonly exchange: FuturesExchange;
  private readonly params: StrategyParams;
  private active_obs: ActiveOb[] = [];
  private plan: TradePlan | null = null;
  private readonly done: Trade[] = [];
  private htf_trend: Trend = 'undefined';
  private active_fvgs: FVG[] = [];

  constructor(deps: SmcStrategyDeps) {
    this.exchange = deps.exchange;
    this.params = deps.params;
  }

  // Бэктест обновляет тренд HTF на закрытии 1ч-бара.
  set_htf_trend(trend: Trend): void { this.htf_trend = trend; }

  // Бэктест обновляет набор активных FVG на закрытии 1ч-бара.
  set_active_fvgs(fvgs: FVG[]): void { this.active_fvgs = fvgs; }

  register_ob(ob: OrderBlock): void {
    this.active_obs.push({
      ob, entered: false,
      expiry_ts: ob.created_ts + this.params.return_window_hours * 3600,
    });
  }

  on_15m_bar(bar: SmcCandle, bos: BosEvent | null): void {
    this.exchange.set_mark(bar.c);

    if (this.plan) {
      if (bar.ts > this.plan.entry_ts) this.manage(bar);
      return;
    }

    // обновить активные ОБ: протухание, инвалидация, вход-в-зону
    const kept: ActiveOb[] = [];
    for (const a of this.active_obs) {
      if (bar.ts > a.expiry_ts) continue;
      const invalidated = a.ob.direction === 'short' ? bar.c.gt(a.ob.top) : bar.c.lt(a.ob.bottom);
      if (invalidated) continue;
      if (bar.l.lte(a.ob.top) && bar.h.gte(a.ob.bottom)) a.entered = true;
      kept.push(a);
    }
    this.active_obs = kept;

    // вход: слом в сторону ОБ, цена входила в зону
    if (!bos) return;
    // фильтр тренда HTF — курс «не торгуем против тренда»; undefined разрешён (нет тренда против которого идти).
    // Исключение: границы боковика (from_range) освобождены от фильтра — торговля от границ боковика допускается против тренда HTF (курс).
    const trend_ok = (ob: OrderBlock): boolean =>
      !this.params.require_htf_trend_alignment || ob.from_range ||
      (ob.direction === 'short' ? this.htf_trend !== 'up' : this.htf_trend !== 'down');
    const matches = this.active_obs.filter((a) =>
      a.entered &&
      ((a.ob.direction === 'short' && bos.direction === 'down') ||
       (a.ob.direction === 'long' && bos.direction === 'up')) &&
      trend_ok(a.ob));
    if (matches.length === 0) return;
    const chosen = matches.reduce((best, a) => (a.ob.created_ts > best.ob.created_ts ? a : best));
    this.enter(chosen.ob, bar);
  }

  trades(): Trade[] {
    return this.done.map((t) => ({ ...t, tp_prices: [...t.tp_prices], exits: t.exits.map((e) => ({ ...e })), confirmations: [...t.confirmations] }));
  }

  private enter(ob: OrderBlock, bar: SmcCandle): void {
    const side: Side = ob.direction === 'short' ? 'SHORT' : 'LONG';
    // конфлюенс-гейт: подтверждения зоны + trend_aligned при согласии с трендом HTF
    const confirmations = [...ob.confirmations];
    if (ob.direction === 'short' ? this.htf_trend === 'down' : this.htf_trend === 'up') {
      confirmations.push('trend_aligned');
    }
    // FVG-конфлюенс: активный имбаланс той же стороны, чьё формирование пересекается с окном импульса ОБ.
    const want_fvg = ob.direction === 'long' ? 'bull' : 'bear';
    const fvg_hit = this.active_fvgs.some((f) =>
      f.direction === want_fvg && f.ts_start <= ob.created_ts && f.ts_end >= ob.sweep_ts);
    if (fvg_hit) confirmations.push('fvg');
    if (confirmations.length < this.params.min_confirmations) return;
    const entry = bar.c;
    const buf = this.params.stop_buffer_pct;
    // стоп: 'sweep_extreme' — за экстремумом свипа (курс), иначе 'ob_edge' — за краем свечи-ОБ
    const stop = this.params.stop_mode === 'sweep_extreme'
      ? (side === 'SHORT' ? ob.extreme.times(Big(1).plus(buf)) : ob.extreme.times(Big(1).minus(buf)))
      : (side === 'SHORT' ? ob.top.times(Big(1).plus(buf)) : ob.bottom.times(Big(1).minus(buf)));
    const R = entry.minus(stop).abs();
    if (R.lte(0)) return;
    const equity = this.exchange.equity();
    const size = position_size_base(equity, entry, stop, { risk_pct: this.params.risk_pct });
    if (size.lte(0)) return;
    const fill = this.exchange.open(side, size, entry);
    const tp_prices = this.params.tp_r_multiples.map((mlt) =>
      side === 'SHORT' ? entry.minus(R.times(mlt)) : entry.plus(R.times(mlt)));
    this.plan = {
      side, entry_ts: bar.ts, entry_price: entry, initial_stop: stop, stop, be_moved: false,
      tp_prices, tp_filled: tp_prices.map(() => false), size, remaining: size,
      risk_usd: size.times(R), realized: Big(0), entry_fee: fill.fee, exits: [],
      setup_type: ob.setup_type, confirmations,
    };
    this.active_obs = this.active_obs.filter((a) => a.ob !== ob);
  }

  private manage(bar: SmcCandle): void {
    const p = this.plan!;
    // 1) стоп первым (консервативно)
    const stop_hit = p.side === 'SHORT' ? bar.h.gte(p.stop) : bar.l.lte(p.stop);
    if (stop_hit) {
      const { realized_pnl } = this.exchange.close(p.remaining, p.stop);
      p.realized = p.realized.plus(realized_pnl);
      p.exits.push({ ts: bar.ts, price: p.stop, size: p.remaining, reason: p.be_moved ? 'be' : 'stop' });
      p.remaining = Big(0);
      this.finish(bar.ts);
      return;
    }
    // 2) тейки по возрастанию R
    const last = p.tp_prices.length - 1;
    for (let k = 0; k < p.tp_prices.length; k++) {
      if (p.tp_filled[k]) continue;
      const tp = p.tp_prices[k]!;
      const hit = p.side === 'SHORT' ? bar.l.lte(tp) : bar.h.gte(tp);
      if (!hit) continue;
      // последний тейк закрывает ровно остаток — точный Big без пыли (строгий close биржи)
      let close_size = k === last ? p.remaining : p.size.times(this.params.tp_fractions[k] ?? Big(0));
      if (close_size.gt(p.remaining)) close_size = p.remaining;
      if (close_size.gt(0)) {
        const { realized_pnl } = this.exchange.close(close_size, tp);
        p.realized = p.realized.plus(realized_pnl);
        p.exits.push({ ts: bar.ts, price: tp, size: close_size, reason: 'tp' });
        p.remaining = p.remaining.minus(close_size);
      }
      p.tp_filled[k] = true;
      if (!p.be_moved) { p.stop = p.entry_price; p.be_moved = true; }
      if (p.remaining.lte(0)) { this.finish(bar.ts); return; }
    }
  }

  private finish(ts: number): void {
    const p = this.plan!;
    // pnl сделки — нетто, включая комиссию входа (реализованный минус комиссия входа)
    const net = p.realized.minus(p.entry_fee);
    this.done.push({
      side: p.side, entry_ts: p.entry_ts, entry_price: p.entry_price, initial_stop: p.initial_stop,
      tp_prices: [...p.tp_prices], exits: p.exits.map((e) => ({ ...e })),
      pnl_usd: net, r_multiple: p.risk_usd.gt(0) ? net.div(p.risk_usd) : Big(0), closed_ts: ts,
      setup_type: p.setup_type, confirmations: [...p.confirmations],
    });
    this.plan = null;
  }
}
