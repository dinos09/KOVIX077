import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_PG_CODES = new Set([
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08006', // connection_failure
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
]);

function isTransientIdleDisconnect(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  if (e.code && TRANSIENT_PG_CODES.has(e.code)) return true;
  const msg = (e.message || '').toLowerCase();
  return (
    msg.includes('connection terminated unexpectedly') ||
    msg.includes('connection terminated') ||
    msg.includes('socket hang up') ||
    msg.includes('econnreset') ||
    msg.includes('epipe') ||
    msg.includes('server closed the connection unexpectedly')
  );
}

export function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; cause?: { code?: string } };
  return e.code === '23505' || e.cause?.code === '23505';
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      // Google Cloud Run connects to Cloud SQL over the encrypted Unix socket (/cloudsql/...),
      // so pg communicates with the local proxy socket with ssl: false.
      ssl: false,
      max: 20,
      min: 0,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 20000,
      statement_timeout: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 5000,
      maxLifetimeSeconds: 180,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err) => {
      const code = (err as { code?: string } | undefined)?.code;
      const message = err instanceof Error ? err.message : String(err);
      if (isTransientIdleDisconnect(err)) {
        // pg.Pool automatically evicts dead idle clients and reconnects on the next query.
        console.warn(`[SQL pool] Idle connection closed (${code ?? message}); pool will reconnect automatically.`);
        return;
      }
      console.error(`[SQL pool] Unexpected idle client error${code ? ` (${code})` : ''}: ${message}`);
    });
  }
  return global._postgresPool;
};

export async function waitForDatabase(maxAttempts = 6, delayMs = 2000): Promise<boolean> {
  const activePool = createPool();
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await activePool.query('SELECT 1');
      if (attempt > 1) {
        console.log(`[SQL pool] Database ready on attempt ${attempt}/${maxAttempts}.`);
      }
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isFinalAttempt = attempt === maxAttempts;
      if (isTransientIdleDisconnect(err) && !isFinalAttempt) {
        console.log(`[SQL pool] Database waking up (attempt ${attempt}/${maxAttempts}), retrying...`);
      } else {
        console.warn(`[SQL pool] Warmup attempt ${attempt}/${maxAttempts} failed: ${msg}`);
      }
      if (!isFinalAttempt) {
        const waitMs = Math.min(delayMs * attempt, 6000);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }
  }
  return false;
}

const pool = createPool();
export const db = drizzle(pool, { schema });
