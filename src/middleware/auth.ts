import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/session.ts';
import { db, isTransientDbError, withDbRetry } from '../db/index.ts';
import { systemSettings, users } from '../db/schema.ts';

export interface AuthContext {
  userId: number | null;
  uid: string;
  email: string;
  name?: string;
  role: 'PATIENT' | 'DOCTOR' | 'ADMIN' | null;
  portal?: 'patient' | 'admin';
  status?: 'ACTIVE' | 'SUSPENDED';
  source: 'firebase' | 'session';
}

function normalizeRole(raw: string | null | undefined): 'PATIENT' | 'DOCTOR' | 'ADMIN' {
  if (raw === 'ADMIN') return 'ADMIN';
  if (raw === 'DOCTOR') return 'DOCTOR';
  return 'PATIENT';
}

export interface AuthRequest extends Request {
  auth?: AuthContext;
}

export function getRevocationSettingKey(userId: number): string {
  return `auth_revoked_after:${userId}`;
}

export async function isTokenRevokedForUser(userId: number, issuedAtMs: number): Promise<boolean> {
  const key = getRevocationSettingKey(userId);
  const [row] = await withDbRetry(() =>
    db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, key)).limit(1),
  );
  if (!row?.value) return false;
  const revokedAfterMs = Number(row.value);
  if (!Number.isFinite(revokedAfterMs) || revokedAfterMs <= 0) return false;
  return issuedAtMs <= revokedAfterMs;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing bearer token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty bearer token' });
    return;
  }

  // First try server-signed MediBridge session token
  if (token.startsWith('mb.')) {
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Unauthorized: Invalid or expired session', code: 'SESSION_EXPIRED' });
      return;
    }
    try {
      const [dbUser, revoked] = await Promise.all([
        withDbRetry(() =>
          db
            .select({
              id: users.id,
              uid: users.uid,
              email: users.email,
              name: users.name,
              role: users.role,
              status: users.status,
            })
            .from(users)
            .where(eq(users.id, payload.userId))
            .limit(1),
        ).then((rows) => rows[0]),
        isTokenRevokedForUser(payload.userId, payload.iatMs),
      ]);

      if (!dbUser) {
        res.status(401).json({ error: 'Unauthorized: Account not found' });
        return;
      }

      if (revoked) {
        res.status(401).json({
          error: 'Your session was invalidated. Please sign in again.',
          code: 'SESSION_REVOKED',
        });
        return;
      }

      if (dbUser.status === 'SUSPENDED') {
        res.status(403).json({ error: 'Your account has been suspended. Contact support.' });
        return;
      }

      req.auth = {
        userId: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        name: dbUser.name,
        role: normalizeRole(dbUser.role),
        portal: payload.portal,
        status: dbUser.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        source: 'session',
      };
      next();
      return;
    } catch (error) {
      console.error('Session lookup failed:', error instanceof Error ? error.message : error);
      const status = isTransientDbError(error) ? 503 : 500;
      res.status(status).json({
        error:
          status === 503
            ? 'Database connection interrupted. Please try again.'
            : 'Authentication verification failed',
      });
      return;
    }
  }

  // Otherwise verify Firebase ID token first (separate from DB lookup so DB hiccups never return 401)
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Firebase ID token verification failed:', error instanceof Error ? error.message : error);
    res.status(401).json({ error: 'Unauthorized: Invalid token' });
    return;
  }

  try {
    const email = (decoded.email ?? '').trim().toLowerCase();
    const [dbUser] = await withDbRetry(() =>
      db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          name: users.name,
          role: users.role,
          status: users.status,
        })
        .from(users)
        .where(eq(users.uid, decoded.uid))
        .limit(1),
    );

    if (dbUser?.status === 'SUSPENDED') {
      res.status(403).json({ error: 'Your account has been suspended. Contact support.' });
      return;
    }

    req.auth = {
      userId: dbUser?.id ?? null,
      uid: decoded.uid,
      email: dbUser?.email ?? email,
      name: dbUser?.name ?? decoded.name,
      role: dbUser ? normalizeRole(dbUser.role) : null,
      status: dbUser?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
      source: 'firebase',
    };
    next();
  } catch (error) {
    console.error('User lookup after Firebase token verification failed:', error instanceof Error ? error.message : error);
    const status = isTransientDbError(error) ? 503 : 500;
    res.status(status).json({
      error:
        status === 503
          ? 'Database connection interrupted. Please try again.'
          : 'Authentication lookup failed',
    });
  }
};

export const requireRegistered = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.auth || req.auth.userId === null || req.auth.role === null) {
    res.status(403).json({ error: 'Complete your MediBridge profile to continue.' });
    return;
  }
  next();
};

export const requireRole = (role: 'PATIENT' | 'DOCTOR' | 'ADMIN') => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.auth || req.auth.userId === null) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (req.auth.role !== role) {
      res.status(403).json({ error: `Access restricted to ${role.toLowerCase()} accounts.` });
      return;
    }
    next();
  };
};

/**
 * Strict Admin RBAC middleware for all /api/admin/* protected endpoints.
 * Requires a valid verified token (Firebase ID token or signed session) AND role === 'ADMIN' in PostgreSQL.
 * Returns 403 Forbidden for unauthenticated or non-admin requests.
 */
export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ') || !authHeader.slice('Bearer '.length).trim()) {
    res.status(403).json({ error: 'Forbidden: Administrator access required.' });
    return;
  }
  await requireAuth(req, res, () => {
    if (
      !req.auth ||
      req.auth.userId === null ||
      req.auth.role !== 'ADMIN' ||
      (req.auth.source === 'session' && req.auth.portal === 'patient')
    ) {
      res.status(403).json({ error: 'Forbidden: Administrator access required.' });
      return;
    }
    next();
  });
};


