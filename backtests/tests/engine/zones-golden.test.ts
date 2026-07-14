import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import Big from 'big.js';
import { load_smc_candles } from '../../io/smc-csv-loader.js';
import { TimeframeBuilder } from '../../engine/timeframe-builder.js';
import { StructureTracker } from '../../../core/domain/smc/structure/structure-tracker.js';
import { LiquidityTracker } from '../../../core/domain/smc/zones/liquidity.js';
import { OrderBlockDetector } from '../../../core/domain/smc/zones/order-block.js';
import { s8 } from '../../../core/domain/smc/decimal.js';
import type { StructureParams } from '../../../core/domain/smc/structure/types.js';
import type { LiquidityParams, OrderBlockParams, OrderBlock, SweepEvent } from '../../../core/domain/smc/zones/types.js';

const SP: StructureParams = { fractal_wing: 2, min_gap_bars: 3 };
const LP: LiquidityParams = { eqh_tolerance: Big('0.0015'), liquidity_lookback: 10 };
const OP: OrderBlockParams = { impulse_min_pct: Big('0.01'), impulse_max_bars: 5, ob_max_pct: Big('0.06'), ob_zone_mode: 'candle', min_swept_swing_count: 1, enabled: true };
const csv = readFileSync(new URL('../fixtures/eth-1m-slice.csv', import.meta.url), 'utf8');

// Композиция слой1 → слой2 на 1ч-барах. Возвращает финальные уровни, свипы и ордерблоки.
function run_zones() {
  const { candles } = load_smc_candles(csv);
  const tf = new TimeframeBuilder(3600);
  const structure = new StructureTracker(SP);
  const liquidity = new LiquidityTracker(LP);
  const ob = new OrderBlockDetector(OP);
  const sweeps: SweepEvent[] = [];
  const obs: OrderBlock[] = [];
  for (const minute of candles) {
    const { bars, closed } = tf.push(minute);
    if (!closed) continue;
    const prev = bars[bars.length - 2]!;
    const { swing } = structure.push_closed_bar(prev);
    if (swing) liquidity.add_swing(swing);
    const swept = liquidity.check_sweeps(prev);
    sweeps.push(...swept);
    obs.push(...ob.push_closed_bar(prev, swept));
  }
  return { levels: liquidity.levels(), sweeps, obs };
}

describe('Зоны на истории ETH (1ч)', () => {
  it('уровни, свипы и ордерблоки совпадают с эталоном (golden snapshot)', () => {
    const { levels, sweeps, obs } = run_zones();
    const summary = {
      levels: levels.map((l) => `${l.ts_last} ${l.kind} ${l.equal ? 'EQ' : '-'} x${l.swing_count} @${s8(l.price)} ${l.swept ? 'swept' : 'active'}`),
      sweeps: sweeps.map((s) => `${s.ts} swept ${s.level.kind} @${s8(s.level.price)}`),
      obs: obs.map((o) => `${o.created_ts} ${o.direction} [${s8(o.bottom)}..${s8(o.top)}] swept@${s8(o.swept_level_price)}`),
    };
    expect(summary).toMatchSnapshot();
  });

  it('без подглядывания: каждый ордерблок подтверждён по данным ≤ его created_ts', () => {
    const { obs, sweeps } = run_zones();
    for (const o of obs) {
      // событие свипа предшествует подтверждению, а свеча-ОБ не позже подтверждения
      expect(o.sweep_ts).toBeLessThanOrEqual(o.created_ts);
      expect(o.ob_bar_ts).toBeLessThanOrEqual(o.created_ts);
    }
    // на текущей фикстуре зоны есть — тест причинности по ОБ не вакуумен
    expect(obs.length).toBeGreaterThan(0);
    expect(sweeps.length).toBeGreaterThan(0);
  });
});
