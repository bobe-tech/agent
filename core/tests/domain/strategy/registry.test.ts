import { describe, it, expect } from 'vitest';
import { StrategyRegistry } from '../../../domain/strategy/registry.js';
import type { Strategy } from '../../../domain/strategy/types.js';

const stub: Strategy = {
  name: 'stub', required_history: 1,
  decide: () => ({ action: 'HOLD', reason: 'заглушка', features_snapshot: {} as never }),
};

describe('StrategyRegistry', () => {
  it('регистрирует и отдаёт стратегию по имени', () => {
    const r = new StrategyRegistry();
    r.register(stub);
    expect(r.get('stub')).toBe(stub);
  });
  it('бросает на неизвестное имя', () => {
    const r = new StrategyRegistry();
    expect(() => r.get('нет')).toThrow();
  });
});
