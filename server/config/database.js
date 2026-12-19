import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool, types } = pg;

// Match PostgREST's JSON serialization of timestamptz values:
// ISO-8601 with Postgres fractional precision and a numeric offset
// (e.g. 2026-05-01T10:35:16.346+00:00) instead of a JS Date string.
types.setTypeParser(1184, (value) => {
  if (value === null) return null;
  return String(value)
    .replace(' ', 'T')
    .replace(/([+-]\d{2})$/, '$1:00');
});

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('Missing DATABASE_URL environment variable');
}

const sslMode = String(process.env.PGSSLMODE || '').toLowerCase();
let ssl;
if (sslMode === 'disable') {
  ssl = false;
} else if (sslMode === 'require' || sslMode === 'prefer') {
  ssl = { rejectUnauthorized: false };
} else if (sslMode === 'verify-ca' || sslMode === 'verify-full') {
  ssl = { rejectUnauthorized: true };
}

const poolMax = Math.min(Math.max(parseInt(process.env.PG_POOL_MAX, 10) || 10, 1), 50);

export const pool = new Pool({
  connectionString,
  max: poolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  application_name: 'pixlery-api',
  ...(ssl !== undefined ? { ssl } : {}),
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error:', error.message);
});

const queryError = (message) => Object.assign(new Error(message), { code: 'PGRST116' });

// Runs a parameterized query and returns { data, error } instead of throwing,
// so route error branches can mirror the previous data-access behavior.
export const tryQuery = async (text, params = [], executor = pool) => {
  try {
    const result = await executor.query(text, params);
    return { data: result.rows, error: null };
  } catch (error) {
    return { data: null, error };
  }
};

// Equivalent of PostgREST .maybeSingle(): 0 rows -> null, >1 rows -> error.
export const queryMaybeOne = async (text, params = [], executor = pool) => {
  const { data, error } = await tryQuery(text, params, executor);
  if (error) return { data: null, error };
  if (data.length === 0) return { data: null, error: null };
  if (data.length > 1) {
    return { data: null, error: queryError('Multiple rows returned for maybeSingle query') };
  }
  return { data: data[0], error: null };
};

// Equivalent of PostgREST .single(): exactly 1 row, otherwise error.
export const queryOne = async (text, params = [], executor = pool) => {
  const { data, error } = await tryQuery(text, params, executor);
  if (error) return { data: null, error };
  if (data.length !== 1) {
    return {
      data: null,
      error: queryError(
        data.length === 0 ? 'No rows returned for single query' : 'Multiple rows returned for single query'
      ),
    };
  }
  return { data: data[0], error: null };
};

export const isUniqueViolation = (error) => Boolean(error && error.code === '23505');

export const withTransaction = async (callback) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('PostgreSQL rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
};

export const closePool = async () => {
  await pool.end();
};

export default pool;
