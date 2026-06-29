// Делегирует в core/config.ts — единый env-aware источник пар (в тестах TEST-пары, в проде боевые).
// Сохраняет прежний публичный API api-слоя (listPairs/getPairCfg/isKnownPair).
import { list_pairs, get_pair_cfg, is_known_pair, type PairCfg } from '../../core/config.js';

export type { PairCfg };

export function listPairs(): string[] {
  return list_pairs();
}

export function getPairCfg(pair: string): PairCfg | null {
  return get_pair_cfg(pair);
}

export function isKnownPair(pair: string): boolean {
  return is_known_pair(pair);
}
