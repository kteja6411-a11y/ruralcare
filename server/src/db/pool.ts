import pg from 'pg';
import { env } from '../config/env.js';

const { Pool } = pg;

const shouldUseSsl =
  env.DATABASE_SSL === 'true' ||
  (env.DATABASE_SSL === 'auto' && /render\.com|sslmode=require/i.test(env.DATABASE_URL));

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: shouldUseSsl ? { rejectUnauthorized: false } : undefined
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err);
});
