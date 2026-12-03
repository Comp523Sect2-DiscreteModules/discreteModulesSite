import pg from 'pg';
import 'dotenv/config';

const { Pool } = pg;

export const pool = new Pool({
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT) || 5432,
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || 'postgres',
  database: process.env.PGDATABASE || 'discrete_math_review',
  // Give up on a connection attempt that gets no answer, rather than hang.
  connectionTimeoutMillis: 10000,
});

// A pooled connection can drop while unused (the database restarting, say). The
// pool discards it and reconnects on the next query, but without a listener the
// 'error' event would crash the whole server.
pool.on('error', (err) => {
  console.error(`Lost an idle database connection: ${err.message}`);
});
