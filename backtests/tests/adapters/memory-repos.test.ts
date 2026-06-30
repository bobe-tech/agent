import { describe, it, expect } from 'vitest';
import { MemoryStore } from '../../adapters/memory-store.js';
import { make_memory_repos } from '../../adapters/memory-repos.js';
import { apply_fill } from '../../../core/domain/trading/position.js';
import type { DomainPosition } from '../../../core/domain/trading/types.js';

const base_open = (): DomainPosition => apply_fill(
  {
    pair: 'ETH/USDT', side: 'LONG', status: 'active',
    orders: [{ id: 'o1', action: 'open', status: 'pending', requested_size: null, requested_amount: 100,
      requested_price: 2000, filled_size: null, filled_amount: null, filled_price: null, ts: 0 }],
    opened_size: 0, opened_amount: 0, opened_price: null, closed_size: null, closed_amount: null,
    closed_price: null, realized_pnl_usd: null, realized_pnl_pct: null, error: false,
  },
  'o1', { filled_size: 0.05, filled_amount: 100, filled_price: 2000 },
);

describe('memory-repos', () => {
  it('save_position присваивает id и возвращает те же агрегаты, load_position читает активную', async () => {
    const store = new MemoryStore();
    const repos = make_memory_repos(store);
    const saved = await repos.save_position(base_open());
    expect(saved.id).toBeTruthy();
    expect(saved.opened_size).toBeCloseTo(0.05);
    expect(saved.opened_price).toBeCloseTo(2000);
    const loaded = await repos.load_position('ETH/USDT');
    expect(loaded?.id).toBe(saved.id);
  });

  it('завершённая позиция не возвращается load_position', async () => {
    const store = new MemoryStore();
    const repos = make_memory_repos(store);
    const completed: DomainPosition = { ...base_open(), status: 'completed' };
    await repos.save_position(completed);
    expect(await repos.load_position('ETH/USDT')).toBeNull();
    expect(store.all_positions()).toHaveLength(1);
  });

  it('load_crsi_samples отдаёт отсчёты в окне и обрезает старые', async () => {
    const store = new MemoryStore();
    const repos = make_memory_repos(store);
    const f = (crsi: number) => ({ close: null, live_close: null, high_24h: null, hv: null, dv: null,
      adx: null, adx_mult: null, crsi, crsi_min: null, crsi_window_hours: 3 });
    await repos.append_journal({ pair: 'ETH/USDT', ts: 1000, action: 'HOLD', features: f(50), bid: 1, ask: 1, reason: '', position_id: null });
    await repos.append_journal({ pair: 'ETH/USDT', ts: 1000 + 4 * 3600, action: 'HOLD', features: f(20), bid: 1, ask: 1, reason: '', position_id: null });
    // окно 3ч на now = 1000 + 4*3600 + 60 → старый отсчёт (ts=1000) выпадает за окно [now-10800, now]
    const now = 1000 + 4 * 3600 + 60;
    const samples = await repos.load_crsi_samples('ETH/USDT', 3, now);
    expect(samples.map((s) => s.crsi)).toEqual([20]);
  });
});
