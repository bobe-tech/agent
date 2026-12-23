import type { Dec } from '../../core/domain/smc/decimal.js';
import type { SmcCandle } from '../../core/domain/smc/market/types.js';
import { MultiTimeframe } from './multi-timeframe.js';
import { StructureTracker } from '../../core/domain/smc/structure/structure-tracker.js';
import type { StructureParams } from '../../core/domain/smc/structure/types.js';
import { LiquidityTracker } from '../../core/domain/smc/zones/liquidity.js';
import { OrderBlockDetector } from '../../core/domain/smc/zones/order-block.js';
import { RangeDetector } from '../../core/domain/smc/zones/range.js';
import { FVGDetector } from '../../core/domain/smc/zones/fvg.js';
import type { LiquidityParams, OrderBlockParams, RangeParams, FvgParams } from '../../core/domain/smc/zones/types.js';
import { FuturesExchange } from '../../core/domain/smc/exchange/futures-exchange.js';
import { SmcStrategy } from '../../core/domain/smc/strategy/smc-strategy.js';
import type { StrategyParams, Trade } from '../../core/domain/smc/strategy/types.js';
import { compute_smc_summary, type SmcSummary } from './smc-metrics.js';

export interface SmcBacktestInput {
  candles: SmcCandle[];
  start_cash: Dec;
  fee_bps: number;
  slippage_bps: number;
  spread_bps: number;
  strategy: StrategyParams;
  structure_htf: StructureParams;
  structure_ltf: StructureParams;
  liquidity: LiquidityParams;
  order_block: OrderBlockParams;
  range: RangeParams;
  fvg: FvgParams;
}

export interface SmcBacktestResult {
  trades: Trade[];
  equity_curve: { ts: number; equity: Dec }[];
  summary: SmcSummary;
}

// Один прогон SMC: минутки → мультиТФ 15м+1ч → слой1(структура) → слой2(зоны) → стратегия → фьючерс-биржа.
export function run_smc_backtest(input: SmcBacktestInput): SmcBacktestResult {
  const mtf = new MultiTimeframe([900, 3600]);
  const structure_1h = new StructureTracker(input.structure_htf);
  const structure_15m = new StructureTracker(input.structure_ltf);
  const liquidity = new LiquidityTracker(input.liquidity);
  const ob_detector = new OrderBlockDetector(input.order_block);
  const range_detector = new RangeDetector(input.range);
  const fvg_detector = new FVGDetector(input.fvg);
  const exchange = new FuturesExchange({
    start_cash: input.start_cash, fee_bps: input.fee_bps,
    slippage_bps: input.slippage_bps, spread_bps: input.spread_bps,
  });
  const strategy = new SmcStrategy({ exchange, params: input.strategy });
  const equity_curve: { ts: number; equity: Dec }[] = [];

  for (const minute of input.candles) {
    const out = mtf.push(minute);
    const h1 = out.get(3600)!;
    if (h1.closed) {
      const prev = h1.bars[h1.bars.length - 2]!;
      const { swing } = structure_1h.push_closed_bar(prev);
      if (swing) liquidity.add_swing(swing);
      if (swing) range_detector.add_swing(swing);
      const sweeps = liquidity.check_sweeps(prev);
      for (const ob of ob_detector.push_closed_bar(prev, sweeps)) strategy.register_ob(ob);
      for (const z of range_detector.check(prev)) strategy.register_ob(z);
      // стратегия знает актуальный тренд HTF к моменту входов на 15м (после обновления структуры/зон)
      strategy.set_htf_trend(structure_1h.state().trend);
      for (const f of fvg_detector.push_closed_bar(prev)) void f; // копим активные FVG
      strategy.set_active_fvgs(fvg_detector.active());
    }
    const m15 = out.get(900)!;
    if (m15.closed) {
      const prev = m15.bars[m15.bars.length - 2]!;
      const { bos } = structure_15m.push_closed_bar(prev);
      strategy.on_15m_bar(prev, bos ?? null);
      equity_curve.push({ ts: prev.ts, equity: exchange.equity() });
    }
  }

  const trades = strategy.trades();
  return { trades, equity_curve, summary: compute_smc_summary(trades, equity_curve, input.start_cash) };
}
