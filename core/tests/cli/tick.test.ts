import { describe, it, expect } from 'vitest';
import { build_tick_deps } from '../../cli/tick.js';
import type { TickRepositories } from '../../application/ports.js';
import { DEFAULT_NO_STOP_DCA_PARAMS } from '../../domain/strategy/default-params.js';

describe('cli tick', () => {
  it('build_tick_deps собирает зависимости для пары', () => {
    const deps = build_tick_deps('TEST/USDT');
    expect(deps.pair).toBe('TEST/USDT');
    expect(deps.strategy.name).toBe('no-stop-dca');
  });

  it('build_tick_deps использует инъецированный repos и замыкает window из params', async () => {
    const calls: Array<[string, number, number]> = [];
    const repos: TickRepositories = {
      load_position: async () => null,
      save_position: async (p) => p,
      append_journal: async () => {},
      load_crsi_samples: async (pair, wh, now) => { calls.push([pair, wh, now]); return []; },
    };
    const deps = build_tick_deps('TEST/USDT', { repos, params: { ...DEFAULT_NO_STOP_DCA_PARAMS, crsi_window_hours: 7 } });
    expect(deps.load_position).toBe(repos.load_position);
    await deps.load_crsi_samples('TEST/USDT', 123);
    expect(calls).toEqual([['TEST/USDT', 7, 123]]);
  });
});
