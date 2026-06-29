import type { Candle, CrsiSample } from '../domain/market/types.js';
import type { DomainPosition, DomainOrder } from '../domain/trading/types.js';
import { apply_fill } from '../domain/trading/position.js';
import type { Strategy, Decision } from '../domain/strategy/types.js';
import type { Exchange } from '../domain/exchange/types.js';
import type { DecisionJournalEntry } from './ports.js';

// Зависимости одного тика: домен + порты (БД/биржа приходят как адаптеры).
export interface TradeTickDeps<P = unknown> {
  pair: string;
  candles: Candle[];
  params: P;
  strategy: Strategy<P>;
  exchange: Exchange;
  now: number;
  load_position: (pair: string) => Promise<DomainPosition | null>;
  save_position: (position: DomainPosition) => Promise<DomainPosition>;
  append_journal: (entry: DecisionJournalEntry) => Promise<void>;
  load_crsi_samples: (pair: string, now: number) => Promise<CrsiSample[]>;
  next_order_id: () => string;
}

// Один тик: состояние → котировка → решение стратегии → исполнение (если не HOLD) → журнал.
export async function run_trade_tick<P>(deps: TradeTickDeps<P>): Promise<{ decision: Decision; position: DomainPosition | null }> {
  const position = await deps.load_position(deps.pair);
  const quote = await deps.exchange.get_quote(deps.pair);
  // Сохранённые живые отсчёты CRSI из журнала: следующий тик видит crsi предыдущих тиков (для crsi_min по окну).
  const crsi_samples = await deps.load_crsi_samples(deps.pair, deps.now);
  const decision = deps.strategy.decide({ candles: deps.candles, quote, position, params: deps.params, now: deps.now, crsi_samples });

  let result_position = position;
  let exec_error: unknown = null;
  try {
    if (decision.action !== 'HOLD') {
      result_position = await execute(deps, position, decision);
    }
  } catch (e) {
    exec_error = e;
  } finally {
    // Журнал пишем ВСЕГДА (даже при ошибке исполнения) — чтобы не терять тик.
    try {
      await deps.append_journal({
        pair: deps.pair, ts: deps.now, action: decision.action, features: decision.features_snapshot,
        bid: quote.bid, ask: quote.ask, reason: decision.reason,
        position_id: result_position ? id_of(result_position) : null,
      });
    } catch (journal_error) {
      // ошибка журнала не должна маскировать ошибку исполнения
      if (!exec_error) throw journal_error;
    }
  }
  if (exec_error) throw exec_error;
  return { decision, position: result_position };
}

// id ПОЗИЦИИ (а не первого ордера): проставляется адаптером save_position из таблицы positions.
function id_of(p: DomainPosition): string | null {
  return p.id ?? null;
}

async function execute<P>(deps: TradeTickDeps<P>, position: DomainPosition | null, decision: Decision): Promise<DomainPosition> {
  const order_id = deps.next_order_id();
  if (decision.action === 'OPEN_LONG' || decision.action === 'ADD') {
    const fill = await deps.exchange.place_market_order({
      pair: deps.pair, side: 'buy', amount_quote: decision.size_usd!, price: decision.price!,
    });
    const order: DomainOrder = {
      id: order_id, action: decision.action === 'OPEN_LONG' ? 'open' : 'add', status: 'pending',
      requested_size: null, requested_amount: decision.size_usd!, requested_price: decision.price!,
      filled_size: null, filled_amount: null, filled_price: null, ts: deps.now,
    };
    const base: DomainPosition = position ?? {
      pair: deps.pair, side: 'LONG', status: 'active', orders: [],
      opened_size: 0, opened_amount: 0, opened_price: null, closed_size: null, closed_amount: null,
      closed_price: null, realized_pnl_usd: null, realized_pnl_pct: null, error: false,
    };
    const with_order: DomainPosition = { ...base, orders: [...base.orders, order] };
    const updated = apply_fill(with_order, order_id, fill);
    return deps.save_position(updated);
  }
  // CLOSE — продаём всю базу.
  const fill = await deps.exchange.place_market_order({
    pair: deps.pair, side: 'sell', amount_base: position!.opened_size, price: decision.price!,
  });
  const order: DomainOrder = {
    id: order_id, action: 'close', status: 'pending',
    requested_size: position!.opened_size, requested_amount: null, requested_price: decision.price!,
    filled_size: null, filled_amount: null, filled_price: null, ts: deps.now,
  };
  const with_order: DomainPosition = { ...position!, orders: [...position!.orders, order] };
  const updated = apply_fill(with_order, order_id, fill);
  return deps.save_position(updated);
}
