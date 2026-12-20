import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 20000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: false,
    });

    global._postgresPool.on('error', (err) => {
      console.warn('Idle SQL pool client disconnected:', err.message);
    });
  }
  return global._postgresPool;
};

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ECONNREFUSED',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08000', // connection_exception
  '08003', // connection_does_not_exist
  '08006', // connection_failure
]);

export function isTransientDbError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth++) {
    if (typeof current === 'object') {
      const rec = current as { code?: unknown; message?: unknown; cause?: unknown };
      if (typeof rec.code === 'string' && TRANSIENT_PG_CODES.has(rec.code)) {
        return true;
      }
      if (typeof rec.message === 'string') {
        const msg = rec.message.toLowerCase();
        if (
          msg.includes('connection terminated') ||
          msg.includes('connection reset') ||
          msg.includes('client has encountered a connection error') ||
          msg.includes('server closed the connection unexpectedly') ||
          msg.includes('socket hang up') ||
          msg.includes('timeout expired')
        ) {
          return true;
        }
      }
      current = rec.cause;
    } else {
      break;
    }
  }
  return false;
}

export async function withDbRetry<T>(operation: () => Promise<T>, retries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (!isTransientDbError(error) || attempt === retries) {
        throw error;
      }
      const delayMs = 200 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

const pool = createPool();
export const db = drizzle(pool, { schema });
