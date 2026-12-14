import pg from 'pg';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is not set');
}

const databaseSsl = process.env.DATABASE_SSL?.trim().toLowerCase();

if (databaseSsl && databaseSsl !== 'true' && databaseSsl !== 'false') {
  throw new Error('DATABASE_SSL must be true or false');
}

export const pool = new pg.Pool({
  connectionString,
  ssl: databaseSsl === 'true' ? { rejectUnauthorized: false } : false,
});
