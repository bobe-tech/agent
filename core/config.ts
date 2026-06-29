// Типизированный доступ к торговым парам. Конфиг выбирается по окружению на этапе загрузки модуля.
import { readFileSync } from 'node:fs';

// Описание торговой пары из конфига.
export interface PairCfg {
  base: string;
  quote: string;
  symbol: string;
  token?: string;
  decimals?: number;
}

interface Config {
  quote_token: { symbol: string; address: string; decimals: number };
  pairs: Record<string, PairCfg>;
}

// Выбор конфига по окружению: тесты (NODE_ENV=test) → config/test.json (виртуальные TEST-пары),
// иначе боевой config/app.json. Путь резолвится от модуля (надёжно при любом cwd/vitest root).
const config_file = process.env.NODE_ENV === 'test' ? 'test.json' : 'app.json';
const cfg = JSON.parse(
  readFileSync(new URL(`../config/${config_file}`, import.meta.url), 'utf8'),
) as Config;

// Список всех известных пар (ключи pairs выбранного конфига).
export function list_pairs(): string[] {
  return Object.keys(cfg.pairs);
}

// Конфиг конкретной пары или null, если пара неизвестна.
export function get_pair_cfg(pair: string): PairCfg | null {
  return cfg.pairs[pair] ?? null;
}

// Известна ли пара в конфиге.
export function is_known_pair(pair: string): boolean {
  return Object.prototype.hasOwnProperty.call(cfg.pairs, pair);
}
