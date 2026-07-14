import { describe, it, expect } from 'vitest';
import Big from 'big.js';
import { OrderBlockDetector } from '../../../../domain/smc/zones/order-block.js';
import type { OrderBlockParams, SweepEvent, LiquidityLevel } from '../../../../domain/smc/zones/types.js';
import type { SmcCandle } from '../../../../domain/smc/market/types.js';

const P: OrderBlockParams = { impulse_min_pct: Big('0.01'), impulse_max_bars: 5, ob_max_pct: Big('0.06'), ob_zone_mode: 'candle', min_swept_swing_count: 1, enabled: true };
const m = (ts: number, o: number, h: number, l: number, c: number, v = 1): SmcCandle => ({ ts, o: Big(o), h: Big(h), l: Big(l), c: Big(c), v: Big(v) });
const lvl = (kind: 'high' | 'low', price: number, swing_count = 2): LiquidityLevel =>
  ({ kind, price: Big(price), ts_first: 0, ts_last: 0, swing_count, equal: true, swept: true, swept_ts: 0 });
const sweep = (kind: 'high' | 'low', price: number, bar: SmcCandle, swing_count = 2): SweepEvent =>
  ({ level: lvl(kind, price, swing_count), ts: bar.ts, bar });

describe('OrderBlockDetector', () => {
  it('свип high + нисходящий импульс → медвежий ОБ = последняя растущая свеча', () => {
    const d = new OrderBlockDetector(P);
    // бычья свеча-ОБ (close>open) на вершине
    d.push_closed_bar(m(0, 1000, 1005, 998, 1004), []);          // растущая, до свипа
    // бар-свип: high 1010 > уровень 1006; растущая
    const sweptBar = m(60, 1004, 1010, 1003, 1009);
    d.push_closed_bar(sweptBar, [sweep('high', 1006, sweptBar)]); // свип, вершина=1010
    // нисходящий импульс: low падает так, что (1010-990)/1010 ≈ 1.98% ≥ 1%
    const out = d.push_closed_bar(m(120, 1008, 1009, 990, 992), []);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ direction: 'short' });
    expect(out[0]!.swept_level_price.eq(1006)).toBe(true);
    // ОБ = последняя растущая свеча ≤ вершины: это бар-свип (1004→1009), зона [1003,1010]
    expect(out[0]!.top.eq(1010)).toBe(true);
    expect(out[0]!.bottom.eq(1003)).toBe(true);
    // экстремум свипа/импульса = бегущий макс high с момента свипа = 1010
    expect(out[0]!.extreme.eq(1010)).toBe(true);
    // метаданные сетапа: тип order_block в setup_type; confirmations — только доп. конфлюенс significant_liquidity (снят EQH-кластер, equal=true)
    expect(out[0]!.setup_type).toBe('order_block');
    expect(out[0]!.confirmations).not.toContain('order_block'); // базовый тип не дублируется в confirmations
    expect(out[0]!.confirmations).toContain('significant_liquidity');
  });

  it('режим level_to_extreme: медвежий ОБ = [уровень..вершина]', () => {
    const d = new OrderBlockDetector({ ...P, ob_zone_mode: 'level_to_extreme' });
    d.push_closed_bar(m(0, 1000, 1005, 998, 1004), []);          // растущая, до свипа
    const sweptBar = m(60, 1004, 1010, 1003, 1009);              // свип, вершина=1010
    d.push_closed_bar(sweptBar, [sweep('high', 1006, sweptBar)]);
    const out = d.push_closed_bar(m(120, 1008, 1009, 990, 992), []); // нисходящий импульс
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ direction: 'short' });
    expect(out[0]!.swept_level_price.eq(1006)).toBe(true);
    // level_to_extreme: top = вершина (extreme=1010), bottom = уровень (level=1006)
    expect(out[0]!.top.eq(1010)).toBe(true);
    expect(out[0]!.bottom.eq(1006)).toBe(true);
  });

  it('импульс без предшествующего свипа → ОБ нет', () => {
    const d = new OrderBlockDetector(P);
    d.push_closed_bar(m(0, 1000, 1005, 998, 1004), []);
    d.push_closed_bar(m(60, 1004, 1010, 1003, 1009), []); // свипа нет
    const out = d.push_closed_bar(m(120, 1008, 1009, 990, 992), []);
    expect(out).toHaveLength(0);
  });

  it('свип без импульса (в окне) → ОБ нет', () => {
    const d = new OrderBlockDetector({ ...P, impulse_max_bars: 2 });
    const sweptBar = m(60, 1004, 1010, 1003, 1009);
    d.push_closed_bar(sweptBar, [sweep('high', 1006, sweptBar)]);
    d.push_closed_bar(m(120, 1008, 1009, 1005, 1007), []); // маленькое движение
    const out = d.push_closed_bar(m(180, 1006, 1008, 1004, 1005), []); // окно истекло, импульса нет
    expect(out).toHaveLength(0);
  });

  it('слишком большой ОБ (> ob_max_pct) отбраковывается', () => {
    const d = new OrderBlockDetector({ ...P, ob_max_pct: Big('0.005') }); // 0.5%
    const sweptBar = m(60, 1004, 1010, 1003, 1009); // размер (1010-1003)/1003 ≈ 0.7% > 0.5%
    d.push_closed_bar(sweptBar, [sweep('high', 1006, sweptBar)]);
    const out = d.push_closed_bar(m(120, 1008, 1009, 990, 992), []);
    expect(out).toHaveLength(0);
  });

  it('свип low + восходящий импульс → бычий ОБ = последняя падающая свеча', () => {
    const d = new OrderBlockDetector(P);
    // Узкая свеча-свип (размах ~0.4% < 1%), чтобы импульс подтвердился на СЛЕДУЮЩЕМ баре, а не внутри свипа.
    const sweptBar = m(60, 992, 994, 990, 991); // падающая (close<open), low 990 < уровень 994
    d.push_closed_bar(sweptBar, [sweep('low', 994, sweptBar)]);
    // восходящий импульс: (1010-990)/990 ≈ 2% ≥ 1%
    const out = d.push_closed_bar(m(120, 992, 1010, 991, 1008), []);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ direction: 'long' });
    expect(out[0]!.swept_level_price.eq(994)).toBe(true);
    // ОБ = последняя падающая свеча ≤ экстремума: это свеча-свип, зона [990, 994]
    expect(out[0]!.bottom.eq(990)).toBe(true);
    expect(out[0]!.top.eq(994)).toBe(true);
    // экстремум свипа/импульса = бегущий мин low с момента свипа = 990
    expect(out[0]!.extreme.eq(990)).toBe(true);
  });

  it('фильтр значимой ликвидности: свип незначимого уровня (swing_count<min) → ОБ нет', () => {
    // min_swept_swing_count: 2 требует кластер EQH/EQL; уровень со swing_count: 1 незначим
    const d = new OrderBlockDetector({ ...P, min_swept_swing_count: 2 });
    const sweptBar = m(60, 1004, 1010, 1003, 1009);
    d.push_closed_bar(sweptBar, [sweep('high', 1006, sweptBar, 1)]); // незначимый уровень
    // импульс есть, но pending не создавался → ОБ нет
    const out = d.push_closed_bar(m(120, 1008, 1009, 990, 992), []);
    expect(out).toHaveLength(0);
  });

  it('фильтр значимой ликвидности: значимый уровень (swing_count≥min) → ОБ создаётся', () => {
    const d = new OrderBlockDetector({ ...P, min_swept_swing_count: 2 });
    const sweptBar = m(60, 1004, 1010, 1003, 1009);
    d.push_closed_bar(sweptBar, [sweep('high', 1006, sweptBar, 2)]); // значимый уровень
    const out = d.push_closed_bar(m(120, 1008, 1009, 990, 992), []);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ direction: 'short' });
  });

  it('enabled:false → детектор отключён, ОБ не создаётся даже при валидном свипе+импульсе', () => {
    const d = new OrderBlockDetector({ ...P, enabled: false });
    d.push_closed_bar(m(0, 1000, 1005, 998, 1004), []);
    const sweptBar = m(60, 1004, 1010, 1003, 1009);
    d.push_closed_bar(sweptBar, [sweep('high', 1006, sweptBar)]);
    const out = d.push_closed_bar(m(120, 1008, 1009, 990, 992), []); // валидный импульс
    expect(out).toHaveLength(0);
  });
});
