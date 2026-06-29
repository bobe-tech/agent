// Загрузка свечей с публичного Binance (klines). Это сеть → infra, не домен.
// Порт core/market.js (fetchOnce/fetchJson/normalize/getCandles): возвращает доменные
// Candle[] {ts,o,h,l,c,v} по возрастанию ts. Anti-repaint здесь НЕ применяется — это сырьё
// для записи в БД; решения принимаются позже на закрытых барах.
import type { Candle } from '../../domain/market/types.js';
import type { PairCfg } from '../../config.js';

// Хост публичных данных Binance (только klines, без ключа и геоограничений). Переопределяется через env.
const BINANCE_API_BASE = process.env['BINANCE_API_BASE'] || 'data-api.binance.vision';

// Таймфрейм → интервал klines. Крон тянет только 1h (4h/1d ресемплятся при чтении в api).
const CANDLE_TF: Record<string, string> = {
  '1h': '1h', hour: '1h',
  '4h': '4h',
  '1d': '1d', day: '1d',
};

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function fetch_once(url: string, timeout_ms = 10000): Promise<unknown> {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeout_ms);
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) {
      const e = new Error(`HTTP ${res.status}`) as Error & { status?: number };
      e.status = res.status; // пробрасываем код, чтобы отличить 429 от остального
      throw e;
    }
    return await res.json();
  } finally {
    clearTimeout(id);
  }
}

// Ретрай с бэкоффом: переходная ошибка → 1с; лимит частоты (429) → длинная пауза (~12с, пока
// не сбросится окно веса Binance). До 4 попыток. Возвращает успех либо перебрасывает последнюю ошибку.
async function fetch_json(url: string, timeout_ms = 10000): Promise<unknown> {
  let last: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await fetch_once(url, timeout_ms);
    } catch (e) {
      last = e;
      if (attempt === 3) break;
      const status = (e as { status?: number }).status;
      await sleep(status === 429 ? 12000 : 1000);
    }
  }
  throw last;
}

// klines Binance: [openTime_ms, o, h, l, c, v, closeTime_ms, ...], по возрастанию. Ключ — openTime
// (мс → Unix-секунды UTC) = время ОТКРЫТИЯ бара; отбрасываем битые строки и сортируем по возрастанию.
export function normalize(list: unknown): Candle[] {
  const rows = Array.isArray(list) ? list : [];
  return rows
    .map((r): Candle => {
      const row = r as unknown[];
      const v = Number(row[5]);
      return {
        ts: Math.floor(Number(row[0]) / 1000),
        o: Number(row[1]),
        h: Number(row[2]),
        l: Number(row[3]),
        c: Number(row[4]),
        v: Number.isFinite(v) ? v : 0,
      };
    })
    .filter((b) => Number.isFinite(b.ts) && Number.isFinite(b.o)
      && Number.isFinite(b.h) && Number.isFinite(b.l) && Number.isFinite(b.c))
    .sort((a, b) => a.ts - b.ts);
}

export interface FetchCandlesOpts {
  timeframe?: string;
  limit?: number;
}

// Свечи пары: запрос klines Binance → normalize → доменные Candle[] {ts,o,h,l,c,v} по возрастанию.
// Включает текущий (незакрытый) бар — это сырьё для записи в БД; стратегия отрежет незакрытый бар сама.
export async function fetch_candles(pair_cfg: PairCfg, opts: FetchCandlesOpts = {}): Promise<Candle[]> {
  const { timeframe = '1h', limit = 300 } = opts;
  const interval = CANDLE_TF[timeframe] ?? '1h';
  const url = `https://${BINANCE_API_BASE}/api/v3/klines?symbol=${encodeURIComponent(pair_cfg.symbol)}&interval=${interval}&limit=${limit}`;
  const json = await fetch_json(url);
  return normalize(json);
}
