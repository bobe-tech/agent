import type { Strategy } from './types.js';

export class StrategyRegistry {
  private readonly strategies = new Map<string, Strategy<any>>();

  register(strategy: Strategy<any>): void {
    this.strategies.set(strategy.name, strategy);
  }

  get(name: string): Strategy<any> {
    const s = this.strategies.get(name);
    if (!s) throw new Error(`неизвестная стратегия: ${name}`);
    return s;
  }
}
