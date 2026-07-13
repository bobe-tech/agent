import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { StructureTracker } from '../../../../domain/smc/structure/structure-tracker.js';
import type { StructureParams } from '../../../../domain/smc/structure/types.js';
import type { SmcCandle } from '../../../../domain/smc/market/types.js';

const P: StructureParams = { fractal_wing: 2, min_gap_bars: 3 };
const m = (ts: number, o: number, h: number, l: number, c: number, v = 1): SmcCandle =>
  ({ ts, o: Big(o), h: Big(h), l: Big(l), c: Big(c), v: Big(v) });

// Кормит трекер серией баров, возвращает финальное состояние.
function feed(bars: SmcCandle[], params = P) {
  const t = new StructureTracker(params);
  for (const b of bars) t.push_closed_bar(b);
  return t;
}

// Бар с заданными h/l; o/c ставим внутрь диапазона, чтобы тело не влияло на фрактал.
// (h+l)/2 — number-арифметика ТОЛЬКО для конструирования тестовой свечи (внутри m обернём в Big).
const bar = (ts: number, h: number, l: number): SmcCandle => m(ts, (h + l) / 2, h, l, (h + l) / 2);

describe('StructureTracker — свинги и метки', () => {
  it('подтверждает свинг-хай 5-барным фракталом с лагом 2 бара', () => {
    // индекс 2 — самый высокий h в окне [0..4]
    const bars = [bar(0, 10, 5), bar(60, 11, 6), bar(120, 20, 8), bar(180, 12, 7), bar(240, 11, 6)];
    const t = new StructureTracker(P);
    const emitted = bars.map((b) => t.push_closed_bar(b).swing ?? null);
    // до индекса 4 (2 бара справа от центра) свинг не подтверждён
    expect(emitted[3]).toBeNull();
    // на индексе 4 подтверждается свинг-хай центра (индекс 2)
    expect(emitted[4]).toMatchObject({ kind: 'high', bar_index: 2 });
    expect(emitted[4]!.price.eq(20)).toBe(true);
  });

  it('размечает чередование HH/HL/LH/LL относительно предыдущего свинга того же типа', () => {
    // low(20), high(21), затем более высокий low(?) и более высокий high → HL, HH
    const bars = [
      bar(0, 12, 10), bar(60, 13, 11),
      bar(120, 12, 5),  bar(180, 13, 11), bar(240, 14, 12),   // low на индексе 2 (l=5)
      bar(300, 30, 20), bar(360, 15, 12), bar(420, 14, 11),   // high на индексе 5 (h=30)
      bar(480, 16, 8),  bar(540, 17, 13), bar(600, 18, 14),   // low на индексе 8 (l=8 > 5 → HL)
      bar(660, 40, 25), bar(720, 20, 15), bar(780, 19, 14),   // high на индексе 11 (h=40 > 30 → HH)
    ];
    const t = feed(bars);
    const s = t.state();
    const labels = s.swings.map((x) => `${x.kind}:${x.label}`);
    expect(labels).toEqual(['low:null', 'high:null', 'low:HL', 'high:HH']);
  });

  it('тренд up при HH+HL, down при LH+LL, иначе undefined', () => {
    // нисходящая: high(null), low(null), high(LH), low(LL)
    const bars = [
      bar(0, 40, 30), bar(60, 39, 29),
      bar(120, 50, 35), bar(180, 38, 28), bar(240, 37, 27),   // high индекс 2 (h=50)
      bar(300, 20, 10), bar(360, 30, 20), bar(420, 31, 21),   // low индекс 5 (l=10)
      bar(480, 45, 33), bar(540, 32, 22), bar(600, 31, 21),   // high индекс 8 (h=45 < 50 → LH)
      bar(660, 15, 5),  bar(720, 25, 15), bar(780, 24, 14),   // low индекс 11 (l=5 < 10 → LL)
    ];
    const t = feed(bars);
    expect(t.state().trend).toBe('down');
  });

  it('отбрасывает противоположный свинг ближе min_gap_bars (контраст 3 vs 1)', () => {
    // Одна и та же серия. high подтверждается на индексе 2, противоположный low —
    // на индексе 4 (расстояние 2 по индексу от high). Оба фрактала реально
    // подтверждаются (справа от центра хватает баров: индекс 4 закрывает индекс 6).
    const bars = [
      bar(0, 20, 15), bar(60, 21, 16),
      bar(120, 40, 18), bar(180, 22, 17), bar(240, 23, 8),   // high индекс 2 (h=40), low индекс 4 (l=8)
      bar(300, 24, 19), bar(360, 25, 20),                    // добивают окно для подтверждения low индекса 4
    ];

    // min_gap_bars: 3 → 4-2=2 < 3 → low отбрасывается, остаётся только high.
    const strict = feed(bars, { fractal_wing: 2, min_gap_bars: 3 }).state().swings;
    // min_gap_bars: 1 → 4-2=2 >= 1 → low принимается, получаем пару high+low.
    const loose = feed(bars, { fractal_wing: 2, min_gap_bars: 1 }).state().swings;

    // С большим порогом близкий противоположный свинг не проходит.
    expect(strict.map((s) => `${s.kind}@${s.bar_index}`)).toEqual(['high@2']);
    // С малым порогом ровно на той же серии он появляется — эффект min_gap налицо.
    expect(loose.map((s) => `${s.kind}@${s.bar_index}`)).toEqual(['high@2', 'low@4']);
    // Разница в составе свингов достигается ТОЛЬКО веткой min_gap.
    expect(loose.length).toBe(strict.length + 1);
  });
});
