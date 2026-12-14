import { afterAll, beforeEach } from 'vitest';
import { pool } from '../../src/config/db.ts';
import { resetDatabase } from '../helpers/db.ts';

beforeEach(resetDatabase);

afterAll(async () => {
  await pool.end();
});
