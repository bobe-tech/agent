import { describe, it, expect } from 'vitest';
import { build_tick_deps } from '../../cli/tick.js';

describe('cli tick', () => {
  it('build_tick_deps собирает зависимости для пары', () => {
    const deps = build_tick_deps('TEST/USDT');
    expect(deps.pair).toBe('TEST/USDT');
    expect(deps.strategy.name).toBe('no-stop-dca');
  });
});
