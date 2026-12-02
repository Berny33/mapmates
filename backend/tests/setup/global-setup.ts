import { loadTestEnv } from './test-env.ts';

export async function setup(): Promise<void> {
  loadTestEnv();

  const { pool } = await import('../../src/config/db.ts');
  const { runMigrations } = await import('../../db/migrate.ts');

  await runMigrations(pool);
  await pool.end();
}
