import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export interface RateLimitRule {
  windowMs: number;
  maxRequests: number;
  lockoutBaseMs?: number;
  lockoutMaxMs?: number;
}

interface RateLimitEntry {
  count: number;
  windowStart: number;
  failures: number;
  lockedUntil: number;
}

const limiterStore = new Map<string, RateLimitEntry>();
const MAX_STORE_ENTRIES = 10_000;

function pruneStoreIfNeeded(now: number): void {
  if (limiterStore.size < MAX_STORE_ENTRIES) return;
  for (const [key, entry] of limiterStore.entries()) {
    if (entry.lockedUntil <= now && now - entry.windowStart > 60 * 60 * 1000) {
      limiterStore.delete(key);
    }
  }
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0]!.trim().slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

export function maskIdentifierForLog(raw: string): string {
  const val = String(raw || '').trim();
  if (!val) return '[empty]';
  if (val.includes('@')) {
    const [local = '', domain = ''] = val.split('@');
    return `${local.slice(0, 2)}***@${domain}`;
  }
  if (/^\+?\d{6,}$/.test(val)) {
    return `${val.slice(0, 3)}***${val.slice(-2)}`;
  }
  return `${val.slice(0, 2)}***`;
}

export function checkRateLimit(
  key: string,
  rule: RateLimitRule,
): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
  const now = Date.now();
  pruneStoreIfNeeded(now);

  let entry = limiterStore.get(key);
  if (!entry) {
    entry = { count: 0, windowStart: now, failures: 0, lockedUntil: 0 };
    limiterStore.set(key, entry);
  }

  if (entry.lockedUntil > now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000));
    return { allowed: false, retryAfterSeconds, remaining: 0 };
  }

  if (now - entry.windowStart >= rule.windowMs) {
    entry.count = 0;
    entry.windowStart = now;
  }

  if (entry.count >= rule.maxRequests) {
    const windowResetSec = Math.max(1, Math.ceil((entry.windowStart + rule.windowMs - now) / 1000));
    return { allowed: false, retryAfterSeconds: windowResetSec, remaining: 0 };
  }

  entry.count += 1;
  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, rule.maxRequests - entry.count),
  };
}

export function recordAuthFailure(
  key: string,
  options: { freeAttempts?: number; baseLockMs?: number; maxLockMs?: number } = {},
): { locked: boolean; retryAfterSeconds: number; failures: number } {
  const now = Date.now();
  const freeAttempts = options.freeAttempts ?? 5;
  const baseLockMs = options.baseLockMs ?? 30_000;
  const maxLockMs = options.maxLockMs ?? 15 * 60 * 1000;

  pruneStoreIfNeeded(now);
  let entry = limiterStore.get(key);
  if (!entry) {
    entry = { count: 0, windowStart: now, failures: 0, lockedUntil: 0 };
    limiterStore.set(key, entry);
  }

  entry.failures += 1;
  if (entry.failures >= freeAttempts) {
    const exponent = Math.min(entry.failures - freeAttempts, 6);
    const lockMs = Math.min(maxLockMs, baseLockMs * Math.pow(2, exponent));
    entry.lockedUntil = now + lockMs;
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil(lockMs / 1000)),
      failures: entry.failures,
    };
  }
  return { locked: false, retryAfterSeconds: 0, failures: entry.failures };
}

export function clearAuthFailures(key: string): void {
  limiterStore.delete(key);
}

export function resetAllRateLimitsForTesting(): void {
  limiterStore.clear();
}

export function applyRateLimitHeaders(res: Response, retryAfterSeconds: number): void {
  res.setHeader('Retry-After', String(Math.max(1, retryAfterSeconds)));
}

export function getSafeRedirectPath(raw: unknown, fallback = '/'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  // Block protocol-relative URLs, backslashes, control chars, and non-relative schemes
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  if (/[\r\n\0]/.test(trimmed)) return fallback;
  try {
    const parsed = new URL(trimmed, 'http://medibridge.local');
    if (parsed.origin !== 'http://medibridge.local') return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function securityHeadersMiddleware(isProduction: boolean) {
  return (req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');

    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0]?.trim().toLowerCase();
    const isHttps = req.secure || forwardedProto === 'https';
    if (isProduction && isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    // Content-Security-Policy tuned for MediBridge + Firebase Google Auth + AI Studio preview iframe
    const scriptSrc = isProduction
      ? "script-src 'self' https://apis.google.com https://accounts.google.com"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com";
    const connectSrc = isProduction
      ? "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com"
      : "connect-src 'self' ws: wss: https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com";

    const csp = [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      connectSrc,
      "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self' https://*.ai.studio https://ai.studio https://*.google.com https://*.googleusercontent.com",
    ].join('; ');

    res.setHeader('Content-Security-Policy', csp);
    next();
  };
}

export function sameOriginCsrfGuard(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  if (!req.path.startsWith('/api/')) {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (!origin) {
    // Non-browser clients / same-origin requests omitting Origin (still require Bearer auth on protected routes)
    next();
    return;
  }

  let originHost = '';
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    res.status(403).json({ error: 'Forbidden: Invalid request origin.', code: 'ORIGIN_INVALID' });
    return;
  }

  const allowedHosts = new Set<string>();
  const reqHost = req.get('host');
  const fwdHost = req.headers['x-forwarded-host'];
  const appUrl = process.env['APP_URL']?.trim();

  if (reqHost) allowedHosts.add(reqHost.toLowerCase());
  if (typeof fwdHost === 'string') {
    for (const h of fwdHost.split(',')) {
      if (h.trim()) allowedHosts.add(h.trim().toLowerCase());
    }
  }
  if (appUrl) {
    try {
      allowedHosts.add(new URL(appUrl).host.toLowerCase());
    } catch {
      // Ignore placeholder APP_URL values
    }
  }

  if (!allowedHosts.has(originHost)) {
    console.warn(
      JSON.stringify({
        event: 'security.csrf_origin_blocked',
        method,
        path: req.path,
        originHost,
        ip: getClientIp(req),
      }),
    );
    res.status(403).json({ error: 'Forbidden: Cross-origin request blocked.', code: 'ORIGIN_MISMATCH' });
    return;
  }

  next();
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function logAuthEvent(
  event: string,
  details: Record<string, string | number | boolean | null | undefined>,
): void {
  const safe: Record<string, string | number | boolean | null> = {
    event,
    ts: new Date().toISOString(),
  };
  for (const [key, value] of Object.entries(details)) {
    if (value === undefined) continue;
    // Never log sensitive keys even if passed accidentally
    if (/pass|secret|token|authorization|cookie|hash/i.test(key)) continue;
    safe[key] = value;
  }
  console.info(JSON.stringify(safe));
}
