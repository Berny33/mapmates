import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import app from '../../src/app.ts';
import { pool } from '../../src/config/db.ts';

describe('GET /api/health', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('responds 200 with status ok', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('trusts the configured number of proxy hops', async () => {
    const originalTrustProxy = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    vi.resetModules();

    try {
      const [{ default: configuredApp }, { pool: configuredPool }] =
        await Promise.all([
          import('../../src/app.ts'),
          import('../../src/config/db.ts'),
        ]);

      expect(configuredApp.get('trust proxy')).toBe(1);
      await configuredPool.end();
    } finally {
      if (originalTrustProxy === undefined) {
        delete process.env.TRUST_PROXY;
      } else {
        process.env.TRUST_PROXY = originalTrustProxy;
      }

      vi.resetModules();
    }
  });

  it('returns a generic server error when the database is unavailable', async () => {
    vi.spyOn(pool, 'query').mockRejectedValue(
      new Error('database credentials must not be exposed'),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  });
});
