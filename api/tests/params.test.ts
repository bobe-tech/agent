import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server.js';
import { withTestTx } from './helpers/db.js';
import { query } from '../../core/db.js';
import { getDepositBases } from '../src/repositories/params.js';

describe('pairs & params routes', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = buildServer();
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /api/pairs returns the list of pairs with the active version', async () => {
    await withTestTx(async () => {
      const res = await app.inject({ method: 'GET', url: '/api/pairs' });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { pairs: { pair: string; active_version: number | null }[] };
      // TEST/USDT is configured in config/test.json and its active params are committed by the test
      // globalSetup (api/tests/global-setup.ts) — the active version must be a number.
      const test_pair = body.pairs.find((p) => p.pair === 'TEST/USDT');
      expect(test_pair).toBeDefined();
      expect(typeof test_pair?.active_version).toBe('number');
    });
  });

  it('GET /api/params/:pair returns the active config', async () => {
    await withTestTx(async () => {
      const res = await app.inject({ method: 'GET', url: '/api/params/TEST%2FUSDT' });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { pair: string; config: Record<string, unknown> };
      expect(body.pair).toBe('TEST/USDT');
      expect(body.config).toBeTypeOf('object');
    });
  });

  it('GET /api/params/:pair for a pair without active params → 404', async () => {
    await withTestTx(async () => {
      const res = await app.inject({ method: 'GET', url: '/api/params/NOPE%2FUSDT' });
      expect(res.statusCode).toBe(404);
    });
  });
});

describe('getDepositBases', () => {
  it('side_mode=long → ×1 ($100/pair with sizes_usd=[20,30,50])', async () => {
    await withTestTx(async () => {
      // Deactivate all active params for TEST/USDT for the duration of the test
      await query(`UPDATE params SET is_active = false WHERE pair = 'TEST/USDT'`);
      // Insert a test record with side_mode='long'
      await query(
        `INSERT INTO params (pair, is_active, config, source)
         VALUES ('TEST/USDT', true, '{"sizes_usd":[20,30,50],"side_mode":"long"}'::jsonb, 'human')`,
      );
      const result = await getDepositBases();
      expect(result.byPair['TEST/USDT']).toBe(100);
    });
  });

  it('side_mode=both → ×2 ($200/pair with sizes_usd=[20,30,50])', async () => {
    await withTestTx(async () => {
      await query(`UPDATE params SET is_active = false WHERE pair = 'TEST2/USDT'`);
      await query(
        `INSERT INTO params (pair, is_active, config, source)
         VALUES ('TEST2/USDT', true, '{"sizes_usd":[20,30,50],"side_mode":"both"}'::jsonb, 'human')`,
      );
      const result = await getDepositBases();
      expect(result.byPair['TEST2/USDT']).toBe(200);
    });
  });

  it('SMC config with deposit_usd → base = deposit (не сумма sizes_usd)', async () => {
    await withTestTx(async () => {
      await query(`UPDATE params SET is_active = false WHERE pair = 'TEST3/USDT'`);
      // deposit_usd задан и есть sizes_usd — база должна взяться из депозита.
      await query(
        `INSERT INTO params (pair, is_active, config, source)
         VALUES ('TEST3/USDT', true, '{"strategy":"smc","side_mode":"both","deposit_usd":10000,"sizes_usd":[20,30,50]}'::jsonb, 'seed')`,
      );
      const result = await getDepositBases();
      expect(result.byPair['TEST3/USDT']).toBe(10000);
    });
  });
});
