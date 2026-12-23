import crypto from 'node:crypto';

const secretBytes = process.env['SESSION_SECRET']
  ? Buffer.from(process.env['SESSION_SECRET'], 'utf8')
  : crypto.randomBytes(32);

export type SessionRole = 'PATIENT' | 'DOCTOR' | 'ADMIN';

// Versioned memory-hard scrypt parameters (OWASP-aligned; legacy salt:hash still supported for existing users)
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const CURRENT_SCRYPT_PREFIX = `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$`;

export interface SessionPayload {
  userId: number;
  uid: string;
  email: string;
  role: SessionRole;
  portal?: 'patient' | 'admin';
  iatMs: number;
  exp: number;
  jti: string;
  typ?: 'access' | 'refresh';
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto
    .scryptSync(plain, salt, SCRYPT_KEYLEN, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      maxmem: SCRYPT_MAXMEM,
    })
    .toString('hex');
  return `${CURRENT_SCRYPT_PREFIX}${salt}$${derived}`;
}

export function isLegacyPasswordHash(storedHash: string): boolean {
  return !storedHash.startsWith('scrypt$');
}

export function verifySecret(plain: string, storedHash: string): boolean {
  if (!plain || !storedHash) return false;
  try {
    if (storedHash.startsWith('scrypt$')) {
      const parts = storedHash.split('$');
      if (parts.length !== 6) return false;
      const [, nStr, rStr, pStr, salt, keyHex] = parts;
      const N = Number(nStr);
      const r = Number(rStr);
      const p = Number(pStr);
      if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || !salt || !keyHex) {
        return false;
      }
      const keyBuf = Buffer.from(keyHex, 'hex');
      if (keyBuf.length === 0) return false;
      const derived = crypto.scryptSync(plain, salt, keyBuf.length, {
        N,
        r,
        p,
        maxmem: Math.max(SCRYPT_MAXMEM, 256 * N * r),
      });
      return derived.length === keyBuf.length && crypto.timingSafeEqual(derived, keyBuf);
    }

    // Legacy format: <hexSalt>:<hexDerived> (Node default scrypt N=16384, r=8, p=1, keylen=64)
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, keyHex] = parts;
    if (!salt || !keyHex) return false;
    const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function signSessionToken(
  payload: Omit<SessionPayload, 'exp' | 'iatMs' | 'jti' | 'typ'>,
  ttlMinutes = 60,
): string {
  const nowMs = Date.now();
  const fullPayload: SessionPayload = {
    ...payload,
    iatMs: nowMs,
    exp: Math.floor(nowMs / 1000) + ttlMinutes * 60,
    jti: crypto.randomUUID(),
    typ: 'access',
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secretBytes)
    .update(encoded)
    .digest('base64url');
  return `mb.${encoded}.${sig}`;
}

export function signRefreshToken(
  payload: Omit<SessionPayload, 'exp' | 'iatMs' | 'jti' | 'typ'>,
  ttlHours = 24 * 7,
): { token: string; jti: string; exp: number } {
  const nowMs = Date.now();
  const jti = crypto.randomUUID();
  const exp = Math.floor(nowMs / 1000) + ttlHours * 3600;
  const fullPayload: SessionPayload = {
    ...payload,
    iatMs: nowMs,
    exp,
    jti,
    typ: 'refresh',
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secretBytes)
    .update(`rf:${encoded}`)
    .digest('base64url');
  return { token: `mbr.${encoded}.${sig}`, jti, exp };
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('mb.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', secretBytes)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!decoded || typeof decoded.userId !== 'number' || typeof decoded.exp !== 'number') {
      return null;
    }
    if (decoded.typ && decoded.typ !== 'access') {
      return null;
    }
    if (decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (decoded.role !== 'PATIENT' && decoded.role !== 'DOCTOR' && decoded.role !== 'ADMIN') {
      return null;
    }
    if (typeof decoded.iatMs !== 'number') {
      decoded.iatMs = 0;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function verifyRefreshToken(token: string): SessionPayload | null {
  if (!token.startsWith('mbr.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', secretBytes)
    .update(`rf:${encoded}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!decoded || typeof decoded.userId !== 'number' || typeof decoded.exp !== 'number') {
      return null;
    }
    if (decoded.typ !== 'refresh' || !decoded.jti) {
      return null;
    }
    if (decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (decoded.role !== 'PATIENT' && decoded.role !== 'DOCTOR' && decoded.role !== 'ADMIN') {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export interface PhoneVerifyPayload {
  phone: string;
  role: 'PATIENT' | 'DOCTOR';
  exp: number;
}

export function signPhoneVerifyToken(phone: string, role: 'PATIENT' | 'DOCTOR', ttlMinutes = 15): string {
  const fullPayload: PhoneVerifyPayload = {
    phone,
    role,
    exp: Math.floor(Date.now() / 1000) + ttlMinutes * 60,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secretBytes)
    .update(`pv:${encoded}`)
    .digest('base64url');
  return `pv.${encoded}.${sig}`;
}

export function verifyPhoneVerifyToken(token: string): PhoneVerifyPayload | null {
  if (!token.startsWith('pv.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', secretBytes)
    .update(`pv:${encoded}`)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as PhoneVerifyPayload;
    if (!decoded || typeof decoded.phone !== 'string' || typeof decoded.exp !== 'number') {
      return null;
    }
    if (decoded.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (decoded.role !== 'PATIENT' && decoded.role !== 'DOCTOR') {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

// Fixed dummy hash used to equalize login verification timing when an account is not found or has no password
export const DUMMY_PASSWORD_HASH = hashSecret(crypto.randomBytes(24).toString('hex'));
