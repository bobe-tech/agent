import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { load_smc_candles } from '../../io/smc-csv-loader.js';
import { TimeframeBuilder } from '../../engine/timeframe-builder.js';
import { StructureTracker } from '../../../core/domain/smc/structure/structure-tracker.js';
import { s8 } from '../../../core/domain/smc/decimal.js';
import type { StructureParams, BosEvent, Swing } from '../../../core/domain/smc/structure/types.js';

const P: StructureParams = { fractal_wing: 2, min_gap_bars: 3 };
const csv = readFileSync(new URL('../fixtures/eth-1m-slice.csv', import.meta.url), 'utf8');

// Прогоняет минутки через 1ч-билдер, закрытые бары — в детектор. Возвращает свинги и BOS.
function run_1h(): { swings: Swing[]; bos: BosEvent[] } {
  const { candles } = load_smc_candles(csv);
  const tf = new TimeframeBuilder(3600);
  const tracker = new StructureTracker(P);
  const bos: BosEvent[] = [];
  for (const minute of candles) {
    const { bars, closed } = tf.push(minute);
    if (closed) {
      const prev_closed = bars[bars.length - 2]!; // только что закрывшийся бар
      const out = tracker.push_closed_bar(prev_closed);
      if (out.bos) bos.push(out.bos);
    }
  }
  return { swings: tracker.state().swings, bos };
}

describe('Структура на истории ETH (1ч)', () => {
  it('разметка совпадает с эталоном (golden snapshot)', () => {
    const { swings, bos } = run_1h();
    const summary = {
      swings: swings.map((s) => `${s.ts} ${s.kind} ${s.label ?? '-'} @${s8(s.price)}`),
      bos: bos.map((b) => `${b.ts} ${b.direction} broke ${s8(b.broken_price)} @${s8(b.close)}`),
    };
    expect(summary).toMatchSnapshot();
  });

  it('без подглядывания: каждый свинг подтверждён минимум через fractal_wing баров после экстремума', () => {
    // Свинг на bar_index i может быть эмитирован только когда подан бар i+wing.
    // Проверяем причинность на эмиссии: собираем (эмиссионный индекс -> свинг) и сверяем лаг.
    const { candles } = load_smc_candles(csv);
    const tf = new TimeframeBuilder(3600);
    const tracker = new StructureTracker(P);
    let closed_index = -1;
    let checked = 0;
    for (const minute of candles) {
      const { bars, closed } = tf.push(minute);
      if (!closed) continue;
      closed_index += 1;
      const out = tracker.push_closed_bar(bars[bars.length - 2]!);
      if (out.swing) {
        expect(closed_index - out.swing.bar_index).toBe(P.fractal_wing);
        checked += 1;
      }
    }
    // Защита от подмены фикстуры на данные без свингов: тест не должен «зеленеть на пустом».
    expect(checked).toBeGreaterThan(0);
  });
});
