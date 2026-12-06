import pg from 'pg';
import { readFile } from 'node:fs/promises';

const { Pool, types } = pg;

// Keep DATE columns as plain 'YYYY-MM-DD' strings so time zones never shift a day.
types.setTypeParser(1082, (v) => v);

const raw = process.env.DATABASE_URL;
if (!raw) {
  console.error('\n  DATABASE_URL is not set. Add your Neon connection string (see README.md).\n');
  process.exit(1);
}

// Neon needs SSL. We strip the URL's ssl flags and set it here so every pg version behaves the same.
const url = new URL(raw);
const isLocal = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
url.searchParams.delete('sslmode');
url.searchParams.delete('channel_binding');

export const pool = new Pool({
  connectionString: url.toString(),
  ssl: isLocal ? false : { rejectUnauthorized: true },
  max: 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
});

// Neon pauses idle databases. A dropped idle connection should never crash the app.
pool.on('error', (err) => console.warn('Postgres pool error (will reconnect):', err.message));

export async function q(text, params = []) {
  const res = await pool.query(text, params);
  return res.rows;
}

export async function one(text, params = []) {
  const rows = await q(text, params);
  return rows[0] || null;
}

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const helpers = {
      q: async (t, p = []) => (await client.query(t, p)).rows,
      one: async (t, p = []) => (await client.query(t, p)).rows[0] || null,
    };
    const result = await fn(helpers);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function migrate() {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
}
