import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { and, asc, desc, eq, gt, ilike, isNull, ne, or, sql } from 'drizzle-orm';
import { db, withDbRetry } from './src/db/index.ts';
import {
  adminAuditLogs,
  doseLogs,
  healthRecords,
  medicines,
  orderRedirectLogs,
  orders,
  otpChallenges,
  passwordHistory,
  passwordResetTokens,
  patientProfiles,
  prescriptions,
  reminders,
  savedMedicineSearches,
  stockLogs,
  systemSettings,
  users,
} from './src/db/schema.ts';
import { SEED_MEDICINES } from './src/db/seedData.ts';
import { runUserDataOnlyReset } from './server/scripts/reset-users.ts';
import { getDefaultDosageLimitForMedicine } from './src/lib/safety.ts';
import { matchMedicines, stripNoiseTokens } from './src/lib/medicineMatcher.ts';
import {
  getLocalMedicineImageForForm,
  isAllowedMedicineImageUrl,
  resolveMedicineImage,
} from './src/lib/medicineImages.ts';
import {
  DUMMY_PASSWORD_HASH,
  hashSecret,
  hashToken,
  isLegacyPasswordHash,
  signPhoneVerifyToken,
  signRefreshToken,
  signSessionToken,
  verifyPhoneVerifyToken,
  verifyRefreshToken,
  verifySecret,
  verifySessionToken,
} from './src/lib/session.ts';
import {
  applyRateLimitHeaders,
  checkRateLimit,
  clearAuthFailures,
  getClientIp,
  logAuthEvent,
  maskIdentifierForLog,
  recordAuthFailure,
  sameOriginCsrfGuard,
  securityHeadersMiddleware,
} from './src/lib/security.ts';
import { isValidPharmacyUrl } from './src/lib/pharmacies.ts';
import {
  authEmailFieldSchema,
  extractEmailZodError,
  forgotPasswordBodySchema,
} from './shared/validation.ts';
import {
  sanitizeCsvCell,
  validateAge,
  validateEmail as validateEmailStrict,
  validateFullPhoneString,
  validateLoginIdentifier,
  validatePasswordPolicy,
  validateUsername,
} from './src/lib/validation.ts';
import {
  SESSION_COOKIE_NAME,
  extractRequestAuthToken,
  getRevocationSettingKey,
  isTokenRevokedForUser,
  requireAdmin,
  requireAuth,
  requireRegistered,
  requireRole,
  type AuthRequest,
} from './src/middleware/auth.ts';

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

const geminiClient = new GoogleGenAI({
  apiKey: process.env['GEMINI_API_KEY'],
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function parseImageDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const rawMime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  return { mimeType: rawMime, base64: match[2] };
}

// Persistent disk storage directory for uploaded prescription files (served via auth-gated endpoint)
const RX_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'prescriptions');
try {
  fs.mkdirSync(RX_UPLOAD_DIR, { recursive: true });
} catch {
  // Ignore if filesystem is read-only; PostgreSQL fileDataUrl remains primary fallback
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

function savePrescriptionToDisk(rxId: number, mimeType: string, dataUrl: string): string | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const base64 = dataUrl.slice(commaIdx + 1);
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0) return null;
    const ext = MIME_TO_EXT[mimeType] || 'bin';
    const filePath = path.join(RX_UPLOAD_DIR, `rx-${rxId}.${ext}`);
    fs.writeFileSync(filePath, buffer);
    return `/api/prescriptions/${rxId}/file`;
  } catch (err) {
    console.warn('Prescription disk save skipped (stored in DB):', err);
    return null;
  }
}

function removePrescriptionFromDisk(rxId: number): void {
  try {
    for (const ext of ['jpg', 'png', 'webp', 'pdf', 'bin']) {
      const candidate = path.join(RX_UPLOAD_DIR, `rx-${rxId}.${ext}`);
      if (fs.existsSync(candidate)) fs.unlinkSync(candidate);
    }
  } catch {
    // Non-fatal cleanup
  }
}

const HEALTH_RECORDS_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'health-records');
try {
  fs.mkdirSync(HEALTH_RECORDS_UPLOAD_DIR, { recursive: true });
} catch {
  // Ignore if filesystem is read-only; PostgreSQL fileDataUrl remains fallback
}

const ALLOWED_HEALTH_RECORD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
const MAX_HEALTH_RECORD_BYTES = 4 * 1024 * 1024; // 4 MB

function saveHealthRecordToDisk(recordId: number, mimeType: string, dataUrl: string): string | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const buffer = Buffer.from(dataUrl.slice(commaIdx + 1), 'base64');
    if (buffer.length === 0) return null;
    const ext = MIME_TO_EXT[mimeType] || 'bin';
    const filePath = path.resolve(HEALTH_RECORDS_UPLOAD_DIR, `hr-${recordId}.${ext}`);
    if (!filePath.startsWith(HEALTH_RECORDS_UPLOAD_DIR + path.sep)) return null;
    fs.writeFileSync(filePath, buffer);
    return `/api/health-records/${recordId}/file`;
  } catch {
    return null;
  }
}

function removeHealthRecordFromDisk(recordId: number): void {
  try {
    for (const ext of ['jpg', 'png', 'webp', 'pdf', 'bin']) {
      const candidate = path.resolve(HEALTH_RECORDS_UPLOAD_DIR, `hr-${recordId}.${ext}`);
      if (!candidate.startsWith(HEALTH_RECORDS_UPLOAD_DIR + path.sep)) continue;
      if (fs.existsSync(candidate)) fs.unlinkSync(candidate);
    }
  } catch {
    // Non-fatal cleanup
  }
}

const MEDICINE_IMAGES_DIR = path.resolve(process.cwd(), 'public', 'images', 'medicines');
const MEDICINE_UPLOADS_DIR = path.join(MEDICINE_IMAGES_DIR, 'uploads');
const DIST_MED_UPLOADS_DIR = path.resolve(process.cwd(), 'dist', 'images', 'medicines', 'uploads');

function ensureMedicineUploadDirs(): void {
  if (!fs.existsSync(MEDICINE_UPLOADS_DIR)) {
    fs.mkdirSync(MEDICINE_UPLOADS_DIR, { recursive: true });
  }
}

function isRequestHttps(req: express.Request): boolean {
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0]?.trim().toLowerCase();
  if (req.secure || fwdProto === 'https') return true;
  const origin = String(req.headers.origin || '').toLowerCase();
  if (origin.startsWith('https://')) return true;
  const host = String(req.get('host') || '').toLowerCase();
  if (isProduction && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) return true;
  return false;
}

function setSessionCookie(
  res: express.Response,
  token: string,
  req: express.Request,
  maxAgeSeconds = 60 * 60 * 24 * 7,
): void {
  const secure = isRequestHttps(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: express.Response, req: express.Request): void {
  // Emit both attribute variants so the cookie is cleared regardless of proxy protocol headers
  const baseParts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  res.append('Set-Cookie', [...baseParts, 'SameSite=Lax'].join('; '));
  if (isRequestHttps(req)) {
    res.append('Set-Cookie', [...baseParts, 'SameSite=None', 'Secure', 'Partitioned'].join('; '));
  } else {
    res.append('Set-Cookie', [...baseParts, 'SameSite=None', 'Secure'].join('; '));
  }
}

function saveMedicineImageToDisk(dataUrl: string, labelHint = 'med'): string {
  const parsed = parseImageDataUrl(dataUrl);
  if (!parsed) return '';
  const extMap: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  const ext = extMap[parsed.mimeType.toLowerCase()];
  if (!ext) return '';
  const buffer = Buffer.from(parsed.base64, 'base64');
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) return '';

  ensureMedicineUploadDirs();
  const safeSlug = String(labelHint || 'med')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'med';
  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 12);
  const fileName = `${safeSlug}-${hash}.${ext}`;

  const targetPath = path.resolve(MEDICINE_UPLOADS_DIR, fileName);
  const safeBase = `${MEDICINE_UPLOADS_DIR}${path.sep}`;
  if (!targetPath.startsWith(safeBase)) return '';

  fs.writeFileSync(targetPath, buffer);

  // Mirror to dist/ if a production build already exists on disk so both dev and prod serve immediately
  try {
    const distRoot = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distRoot)) {
      if (!fs.existsSync(DIST_MED_UPLOADS_DIR)) {
        fs.mkdirSync(DIST_MED_UPLOADS_DIR, { recursive: true });
      }
      const distTarget = path.resolve(DIST_MED_UPLOADS_DIR, fileName);
      if (distTarget.startsWith(`${DIST_MED_UPLOADS_DIR}${path.sep}`)) {
        fs.writeFileSync(distTarget, buffer);
      }
    }
  } catch (mirrorErr) {
    console.warn('Could not mirror uploaded medicine image to dist/:', mirrorErr instanceof Error ? mirrorErr.message : mirrorErr);
  }

  return `/images/medicines/uploads/${fileName}?v=${Date.now()}`;
}

function normalizeAdminPortalPath(raw: string | undefined): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '/mb-portal-access';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const cleaned = withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
  return cleaned.toLowerCase();
}

const ADMIN_PORTAL_PATH = '/admin';
const ADMIN_PORTAL_ALIAS = normalizeAdminPortalPath(process.env['VITE_ADMIN_PORTAL_PATH']);

function renderNotFoundHtml(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>404 Not Found — MediBridge</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F8FAFC;font-family:system-ui,-apple-system,sans-serif;color:#0F172A;padding:24px}.card{max-width:420px;width:100%;background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:32px;text-align:center;box-shadow:0 4px 20px rgba(15,23,42,.06)}h1{margin:0 0 8px;font-size:48px;color:#0F2F2A}h2{margin:0 0 12px;font-size:18px}p{margin:0 0 24px;font-size:14px;color:#64748B;line-height:1.5}a{display:inline-block;background:#0D9488;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 20px;border-radius:10px}</style></head><body><div class="card"><h1>404</h1><h2>Page Not Found</h2><p>The page you requested does not exist or has been moved.</p><a href="/">Return Home</a></div></body></html>`;
}
void renderNotFoundHtml;

// Lightweight SSE broadcast hub for live Admin <-> Patient propagation
type SyncEventType = 'medicine_updated' | 'order_updated' | 'prescription_updated' | 'customer_updated';
interface SseClient {
  id: string;
  userId: number;
  role: string;
  res: express.Response;
}
const sseClients = new Map<string, SseClient>();

function emitSyncEvent(
  type: SyncEventType,
  payload: { entityId?: number | string | null; patientId?: number | null; status?: string } = {},
): void {
  const message = `data: ${JSON.stringify({ type, ...payload, ts: Date.now() })}\n\n`;
  for (const client of sseClients.values()) {
    const isAdmin = client.role === 'ADMIN';
    const isRelevant =
      isAdmin ||
      type === 'medicine_updated' ||
      (payload.patientId && client.userId === payload.patientId);
    if (!isRelevant) continue;
    try {
      client.res.write(message);
    } catch {
      sseClients.delete(client.id);
    }
  }
}

let seedPromise: Promise<void> | null = null;

async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      try {
        const existingRows = await withDbRetry(() =>
          db.select({ id: medicines.id, name: medicines.name, maxDailyDosage: medicines.maxDailyDosage, maxDailyDoses: medicines.maxDailyDoses }).from(medicines),
        );
        const existingNames = new Set(existingRows.map((r) => r.name.trim().toLowerCase()));
        const missingSeeds = SEED_MEDICINES.filter(
          (m) => !existingNames.has(m.name.trim().toLowerCase()),
        );

        if (missingSeeds.length > 0) {
          await withDbRetry(() =>
            db.insert(medicines).values(
              missingSeeds.map((m) => {
                const limits = getDefaultDosageLimitForMedicine(m.name, m.strength, m.dosageForm);
                return {
                  ...m,
                  maxDailyDosage: limits.maxDailyDosage,
                  maxDailyDoses: limits.maxDailyDoses,
                };
              }),
            ),
          );
        }

        // Backfill consumption limits for any seeded medicines lacking them
        const missingLimits = await withDbRetry(() =>
          db
            .select()
            .from(medicines)
            .where(or(isNull(medicines.maxDailyDosage), isNull(medicines.maxDailyDoses))),
        );
        for (const med of missingLimits) {
          const limits = getDefaultDosageLimitForMedicine(med.name, med.strength, med.dosageForm);
          await withDbRetry(() =>
            db
              .update(medicines)
              .set({
                maxDailyDosage: med.maxDailyDosage ?? limits.maxDailyDosage,
                maxDailyDoses: med.maxDailyDoses ?? limits.maxDailyDoses,
              })
              .where(eq(medicines.id, med.id)),
          );
        }

        // Normalize legacy /src/assets/images/, null, or external URLs to verified local /images/medicines/*.jpg paths
        const allMedsForImg = await withDbRetry(() =>
          db
            .select({ id: medicines.id, dosageForm: medicines.dosageForm, imageUrl: medicines.imageUrl })
            .from(medicines),
        );
        for (const m of allMedsForImg) {
          const normalized = resolveMedicineImage(m.imageUrl, m.dosageForm);
          if (m.imageUrl !== normalized) {
            await withDbRetry(() =>
              db.update(medicines).set({ imageUrl: normalized }).where(eq(medicines.id, m.id)),
            );
          }
        }

        const allRemsForImg = await withDbRetry(() =>
          db
            .select({ id: reminders.id, dosageForm: reminders.dosageForm, imageUrl: reminders.imageUrl })
            .from(reminders),
        );
        for (const r of allRemsForImg) {
          const normalized = resolveMedicineImage(r.imageUrl, r.dosageForm);
          if (r.imageUrl !== normalized) {
            await withDbRetry(() =>
              db.update(reminders).set({ imageUrl: normalized }).where(eq(reminders.id, r.id)),
            );
          }
        }

        // Backfill inventory pricing/stock/expiry only for built-in seeded medicines missing expiryDate
        const seedNameSet = new Set(SEED_MEDICINES.map((sm) => sm.name.trim().toLowerCase()));
        const medsMissingMeta = (
          await withDbRetry(() =>
            db
              .select({
                id: medicines.id,
                name: medicines.name,
                dosageForm: medicines.dosageForm,
                isRxRequired: medicines.isRxRequired,
                expiryDate: medicines.expiryDate,
              })
              .from(medicines)
              .where(isNull(medicines.expiryDate)),
          )
        ).filter((m) => seedNameSet.has(m.name.trim().toLowerCase()));
        for (let i = 0; i < medsMissingMeta.length; i++) {
          const m = medsMissingMeta[i];
          const basePrice = m.dosageForm === 'Inhaler' ? 360 : m.dosageForm === 'Syrup' ? 145 : m.dosageForm === 'Drops' ? 115 : m.isRxRequired ? 185 : 65;
          const price = basePrice + ((m.id * 17) % 95);
          // Give a realistic spread of in-stock, low-stock, and expiring-soon dates for live inventory alerts
          const stockQuantity = i % 9 === 0 ? 6 : i % 13 === 0 ? 3 : 28 + ((m.id * 7) % 85);
          const lowStockThreshold = 10;
          const expiryOffsetDays = i % 11 === 0 ? 18 : i % 17 === 0 ? -5 : 180 + ((m.id * 29) % 480);
          const exp = new Date(Date.now() + expiryOffsetDays * 24 * 60 * 60 * 1000);
          const expiryDate = formatLocalDateISO(exp);
          await withDbRetry(() =>
            db
              .update(medicines)
              .set({ price, stockQuantity, lowStockThreshold, expiryDate })
              .where(eq(medicines.id, m.id)),
          );
        }
      } catch (err) {
        seedPromise = null;
        console.error('Database seed failed:', err);
        throw err;
      }
    })();
  }
  return seedPromise;
}

const PASSWORD_REUSED_ERROR = 'You cannot reuse a previously used password.';

async function isPasswordReused(
  txOrDb: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: number,
  candidatePassword: string,
  currentPasswordHash: string | null | undefined,
): Promise<boolean> {
  if (currentPasswordHash && verifySecret(candidatePassword, currentPasswordHash)) {
    return true;
  }
  const historyRows = await txOrDb
    .select({ passwordHash: passwordHistory.passwordHash })
    .from(passwordHistory)
    .where(eq(passwordHistory.userId, userId));
  for (const row of historyRows) {
    if (row.passwordHash && verifySecret(candidatePassword, row.passwordHash)) {
      return true;
    }
  }
  return false;
}

async function ensureHashInPasswordHistory(
  txOrDb: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: number,
  hash: string | null | undefined,
): Promise<void> {
  if (!hash) return;
  const existing = await txOrDb
    .select({ id: passwordHistory.id })
    .from(passwordHistory)
    .where(and(eq(passwordHistory.userId, userId), eq(passwordHistory.passwordHash, hash)))
    .limit(1);
  if (existing.length === 0) {
    await txOrDb.insert(passwordHistory).values({ userId, passwordHash: hash });
  }
}

async function revokeUserSessions(
  txOrDb: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: number,
): Promise<void> {
  const key = getRevocationSettingKey(userId);
  const value = String(Date.now());
  await txOrDb
    .insert(systemSettings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: systemSettings.key,
      set: { value, updatedAt: new Date() },
    });
}

function getConsumedRefreshKey(jti: string): string {
  return `refresh_used:${hashToken(jti).slice(0, 32)}`;
}

async function fetchFullUser(userId: number) {
  const [userRow] = await withDbRetry(() =>
    db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        username: users.username,
        phone: users.phone,
        name: users.name,
        age: users.age,
        role: users.role,
        status: users.status,
        emailVerified: users.emailVerified,
        passwordHash: users.passwordHash,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  );

  if (!userRow) return null;

  const [patientProfile] = await withDbRetry(() =>
    db
      .select({
        age: patientProfiles.age,
        bloodGroup: patientProfiles.bloodGroup,
        emergencyContact: patientProfiles.emergencyContact,
        allergies: patientProfiles.allergies,
        preferredLanguage: patientProfiles.preferredLanguage,
        dashboardTemplate: patientProfiles.dashboardTemplate,
      })
      .from(patientProfiles)
      .where(eq(patientProfiles.userId, userId))
      .limit(1),
  );

  const { passwordHash, ...safeUser } = userRow;
  const normalizedRole = userRow.role === 'ADMIN' ? ('ADMIN' as const) : ('PATIENT' as const);
  return {
    ...safeUser,
    hasPassword: Boolean(passwordHash),
    role: normalizedRole,
    patientProfile: patientProfile ?? null,
  };
}

function isAdminEnvConfigured(): boolean {
  const envPw = process.env['ADMIN_PASSWORD']?.trim();
  return Boolean(envPw && envPw.length >= 6);
}

function timingSafeCompareText(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function countAdminUsers(): Promise<number> {
  const [row] = await withDbRetry(() =>
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'ADMIN')),
  );
  return Number(row?.count ?? 0);
}

async function logAdminAction(
  auth: AuthRequest['auth'],
  action: string,
  entityType: string,
  entityId?: string | number | null,
  details?: string,
) {
  try {
    await db.insert(adminAuditLogs).values({
      adminUserId: auth?.userId ?? null,
      adminEmail: auth?.email ?? 'admin@medibridge.local',
      action,
      entityType,
      entityId: entityId !== undefined && entityId !== null ? String(entityId) : null,
      details: details ?? null,
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}

interface ResendDispatchResult {
  ok: boolean;
  reason?: 'not_configured' | 'sandbox_restricted' | 'api_error' | 'network_error';
  status?: number;
  errorMessage?: string;
}

function isResendSandboxRecipientError(status: number, message?: string): boolean {
  return status === 403 && /only send testing emails to your own email address/i.test(message || '');
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskEmailForLog(email: string): string {
  const [local = '', domain = ''] = String(email || '').split('@');
  if (!domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

const RESEND_FALLBACK_FROM = 'MediBridge <onboarding@resend.dev>';

const UNVERIFIABLE_SENDER_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.co.uk',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'rediffmail.com',
  'zoho.com',
]);

function extractEmailAddress(value: string): string {
  const angleMatch = value.match(/<([^<>@\s]+@[^<>@\s]+)>/);
  if (angleMatch) return angleMatch[1].trim().toLowerCase();
  const bareMatch = value.trim().match(/^([^<>\s]+@[^<>\s]+)$/);
  return bareMatch ? bareMatch[1].toLowerCase() : '';
}

function getEmailDomain(address: string): string {
  const atIndex = address.lastIndexOf('@');
  return atIndex >= 0 ? address.slice(atIndex + 1).toLowerCase() : '';
}

async function postResendEmail(
  apiKey: string,
  payload: { from: string; to: string[]; subject: string; html: string; reply_to?: string },
): Promise<{ ok: boolean; status: number; id?: string; errorMessage?: string }> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });

  const rawText = await res.text();
  let parsed: { id?: string; message?: string; name?: string } | null = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const safeErr =
      parsed?.message || parsed?.name || rawText.slice(0, 200) || `HTTP ${res.status}`;
    return { ok: false, status: res.status, errorMessage: safeErr };
  }

  return { ok: true, status: res.status, id: parsed?.id };
}

async function sendEmailViaResend(
  to: string,
  subject: string,
  html: string,
): Promise<ResendDispatchResult> {
  const apiKey = process.env['RESEND_API_KEY']?.trim();
  const configuredFrom =
    process.env['RESEND_FROM_EMAIL']?.trim() || process.env['EMAIL_FROM']?.trim() || '';

  if (!apiKey) {
    console.warn(
      '[Resend] Skipped email dispatch: RESEND_API_KEY is not set in the server environment.',
    );
    return { ok: false, reason: 'not_configured' };
  }

  const configuredAddress = configuredFrom ? extractEmailAddress(configuredFrom) : '';
  const configuredDomain = configuredAddress ? getEmailDomain(configuredAddress) : '';
  const isConsumerDomain = Boolean(
    configuredDomain && UNVERIFIABLE_SENDER_DOMAINS.has(configuredDomain),
  );

  let effectiveFrom = configuredFrom || RESEND_FALLBACK_FROM;
  let replyTo: string | undefined;

  if (configuredFrom && (!configuredAddress || isConsumerDomain)) {
    console.info(
      `[Resend] Configured sender uses unverifiable domain ("${configuredDomain || 'invalid'}"); using "${RESEND_FALLBACK_FROM}"${configuredAddress ? ` with reply_to="${maskEmailForLog(configuredAddress)}"` : ''}. Verify a custom domain at https://resend.com/domains to send from your own address.`,
    );
    effectiveFrom = RESEND_FALLBACK_FROM;
    if (configuredAddress) replyTo = configuredAddress;
  }

  try {
    const firstAttempt = await postResendEmail(apiKey, {
      from: effectiveFrom,
      to: [to],
      subject,
      html,
      ...(replyTo ? { reply_to: replyTo } : {}),
    });

    if (firstAttempt.ok) {
      console.info(
        `[Resend] Email dispatched (id=${firstAttempt.id || 'unknown'}, from="${effectiveFrom}", to="${maskEmailForLog(to)}")`,
      );
      return { ok: true };
    }

    const isUnverifiedDomainError =
      firstAttempt.status === 403 &&
      /domain.*not verified/i.test(firstAttempt.errorMessage || '');

    if (isUnverifiedDomainError && effectiveFrom !== RESEND_FALLBACK_FROM) {
      console.warn(
        `[Resend] Custom sender domain not verified (status=403); retrying with "${RESEND_FALLBACK_FROM}"${configuredAddress ? ` and reply_to="${maskEmailForLog(configuredAddress)}"` : ''}.`,
      );
      const retryAttempt = await postResendEmail(apiKey, {
        from: RESEND_FALLBACK_FROM,
        to: [to],
        subject,
        html,
        ...(configuredAddress ? { reply_to: configuredAddress } : {}),
      });

      if (retryAttempt.ok) {
        console.info(
          `[Resend] Email dispatched via fallback sender (id=${retryAttempt.id || 'unknown'}, from="${RESEND_FALLBACK_FROM}", to="${maskEmailForLog(to)}")`,
        );
        return { ok: true };
      }

      if (isResendSandboxRecipientError(retryAttempt.status, retryAttempt.errorMessage)) {
        console.warn(
          `[Resend] Testing mode restriction (to="${maskEmailForLog(to)}"): ${retryAttempt.errorMessage}`,
        );
        return {
          ok: false,
          reason: 'sandbox_restricted',
          status: retryAttempt.status,
          errorMessage: retryAttempt.errorMessage,
        };
      }

      console.error(
        `[Resend] Fallback sender dispatch failed (status=${retryAttempt.status}, from="${RESEND_FALLBACK_FROM}", to="${maskEmailForLog(to)}"): ${retryAttempt.errorMessage}`,
      );
      return {
        ok: false,
        reason: 'api_error',
        status: retryAttempt.status,
        errorMessage: retryAttempt.errorMessage,
      };
    }

    if (isResendSandboxRecipientError(firstAttempt.status, firstAttempt.errorMessage)) {
      console.warn(
        `[Resend] Testing mode restriction (to="${maskEmailForLog(to)}"): ${firstAttempt.errorMessage}`,
      );
      return {
        ok: false,
        reason: 'sandbox_restricted',
        status: firstAttempt.status,
        errorMessage: firstAttempt.errorMessage,
      };
    }

    const displayFrom =
      effectiveFrom === RESEND_FALLBACK_FROM
        ? RESEND_FALLBACK_FROM
        : configuredAddress
          ? maskEmailForLog(configuredAddress)
          : effectiveFrom;
    console.error(
      `[Resend] Email dispatch failed (status=${firstAttempt.status}, from="${displayFrom}", to="${maskEmailForLog(to)}"): ${firstAttempt.errorMessage}`,
    );
    return {
      ok: false,
      reason: 'api_error',
      status: firstAttempt.status,
      errorMessage: firstAttempt.errorMessage,
    };
  } catch (err) {
    const safeMessage = err instanceof Error ? err.message : 'Unknown network error';
    console.error(
      `[Resend] Network error dispatching email (from="${effectiveFrom}", to="${maskEmailForLog(to)}"): ${safeMessage}`,
    );
    return { ok: false, reason: 'network_error', errorMessage: safeMessage };
  }
}

function getAppBaseUrl(req: express.Request): string {
  const configured = process.env['APP_URL']?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      console.warn('[AppUrl] Ignoring invalid APP_URL env value; falling back to request host headers.');
    }
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

const resendCooldownMap = new Map<string, number>();

function getCooldownRemainingSeconds(key: string): number {
  const expiresAt = resendCooldownMap.get(key);
  if (!expiresAt) return 0;
  const remaining = Math.ceil((expiresAt - Date.now()) / 1000);
  if (remaining <= 0) {
    resendCooldownMap.delete(key);
    return 0;
  }
  return remaining;
}

function setCooldown(key: string, seconds: number): void {
  resendCooldownMap.set(key, Date.now() + seconds * 1000);
  if (resendCooldownMap.size > 5000) {
    const now = Date.now();
    for (const [k, exp] of resendCooldownMap.entries()) {
      if (exp <= now) resendCooldownMap.delete(k);
    }
  }
}

function normalizeOtpPhone(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const checked = validateFullPhoneString(trimmed, '+91');
  if (checked.valid && checked.e164) return checked.e164;
  return normalizePhone(trimmed);
}

function csvRow(cells: unknown[]): string {
  return cells.map((c) => sanitizeCsvCell(c)).join(',');
}

const VALID_ORDER_STATUSES = ['Pending', 'Confirmed', 'Processing', 'Dispatched', 'Delivered', 'Cancelled'] as const;
const MAX_MED_IMAGE_BYTES = 1_500_000;

function sanitizeMedicineImageInput(raw: unknown, dosageForm: string, medicineName = 'med'): string {
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('data:image/') && trimmed.length <= MAX_MED_IMAGE_BYTES && parseImageDataUrl(trimmed)) {
      const savedUrl = saveMedicineImageToDisk(trimmed, medicineName);
      if (savedUrl) return savedUrl;
      return trimmed;
    }
    if (isAllowedMedicineImageUrl(trimmed)) {
      return resolveMedicineImage(trimmed, dosageForm);
    }
  }
  return '';
}

async function isUsernameTaken(usernameLower: string, excludeUserId?: number): Promise<boolean> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(
      excludeUserId
        ? and(eq(users.usernameLower, usernameLower), ne(users.id, excludeUserId))
        : eq(users.usernameLower, usernameLower),
    )
    .limit(1);
  return rows.length > 0;
}

void systemSettings;
void asc;
void gt;

function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function normalizePhone(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[^\d+]/g, '').trim() : '';
}

function isValidDateISO(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isValidTimeHHMM(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function formatLocalDateISO(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatLocalTime12h(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function rxMatchesMedicine(
  rx: { medicineId: number | null; medicineNameSnapshot: string | null },
  target: { medicineId: number | null; medicineName: string },
): boolean {
  if (rx.medicineId !== null && target.medicineId !== null) {
    return rx.medicineId === target.medicineId;
  }
  const snap = (rx.medicineNameSnapshot ?? '').trim().toLowerCase();
  const targetName = target.medicineName.trim().toLowerCase();
  if (!snap || !targetName) return false;
  if (snap === targetName) return true;
  // Compare stripped core token (e.g. "amoxicillin" inside "Amoxicillin 500mg")
  const snapCore = snap.split(/\s+/)[0] ?? '';
  const targetCore = targetName.split(/\s+/)[0] ?? '';
  return snapCore.length >= 4 && targetCore.length >= 4 && snapCore === targetCore;
}

interface PrescriptionVerificationOutcome {
  status: 'APPROVED' | 'PENDING' | 'REJECTED';
  issuedSummary: string;
  doctorNotes: string;
  reviewedAt: Date | null;
}

async function verifyPrescriptionDocument(
  fileMimeType: string,
  fileDataUrl: string,
  expectedMedicineName: string | null,
): Promise<PrescriptionVerificationOutcome> {
  // Non-image PDFs require manual/pharmacist review; never auto-approve PDFs without visual verification
  if (fileMimeType === 'application/pdf') {
    return {
      status: 'PENDING',
      issuedSummary: 'PDF uploaded — awaiting manual verification',
      doctorNotes:
        'Ordering remains locked until this PDF prescription is explicitly verified. Upload a clear JPG/PNG photo for instant automated verification.',
      reviewedAt: null,
    };
  }

  if (!process.env['GEMINI_API_KEY']) {
    return {
      status: 'PENDING',
      issuedSummary: 'Uploaded — automated verification unavailable',
      doctorNotes:
        'Verification service is currently unavailable. Ordering remains locked until this prescription is verified.',
      reviewedAt: null,
    };
  }

  const parsed = parseImageDataUrl(fileDataUrl);
  if (!parsed) {
    return {
      status: 'REJECTED',
      issuedSummary: 'Invalid prescription image format',
      doctorNotes: 'Please upload a valid JPG, PNG, or WebP photo of your prescription.',
      reviewedAt: new Date(),
    };
  }

  const medClause = expectedMedicineName
    ? ` Also check whether the prescription plausibly lists or relates to "${expectedMedicineName}" (including its generic/salt name or brand alias). If it clearly belongs to a completely different unrelated drug, set matchesExpectedMedicine=false.`
    : ' Set matchesExpectedMedicine=true if no specific medicine name is requested.';

  try {
    const interaction = await geminiClient.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are a strict medical prescription verification checker. Mark isRealPrescription=true ONLY if the image visibly looks like a genuine medical prescription (doctor/clinic letterhead or signature, patient details, Rx symbol, or medication list with dosage instructions). Reject blank pages, selfies, random objects, food, memes, screenshots of unrelated pages, or doodles. Mark isClearlyReadable=true ONLY if the text and medicine names are legible (not severely blurry, dark, or cropped). Mark isExpired=true ONLY if a clearly visible date/validity clearly shows the prescription is expired (older than 6 months for routine Rx). Never guess or auto-approve unclear images.' +
        medClause,
      input: [
        {
          type: 'image',
          mime_type: parsed.mimeType,
          data: parsed.base64,
        },
        {
          type: 'text',
          text: `Verify this prescription image strictly. Current local date: ${formatLocalDateISO()}. Expected medicine: ${expectedMedicineName || 'Any valid Rx medicine'}.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            isRealPrescription: { type: 'boolean' },
            isClearlyReadable: { type: 'boolean' },
            isExpired: { type: 'boolean' },
            matchesExpectedMedicine: { type: 'boolean' },
            detectedMedicines: { type: 'array', items: { type: 'string' } },
            summary: { type: 'string' },
            warningReason: { type: 'string' },
          },
          required: [
            'isRealPrescription',
            'isClearlyReadable',
            'isExpired',
            'matchesExpectedMedicine',
            'detectedMedicines',
            'summary',
            'warningReason',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const result = JSON.parse(rawText) as {
      isRealPrescription?: boolean;
      isClearlyReadable?: boolean;
      isExpired?: boolean;
      matchesExpectedMedicine?: boolean;
      detectedMedicines?: string[];
      summary?: string;
      warningReason?: string;
    };

    const isReal = Boolean(result.isRealPrescription);
    const isReadable = Boolean(result.isClearlyReadable);
    const isExpired = Boolean(result.isExpired);
    const matchesExpected = expectedMedicineName ? Boolean(result.matchesExpectedMedicine) : true;
    const summaryText = typeof result.summary === 'string' ? result.summary.trim().slice(0, 240) : '';
    const warningText = typeof result.warningReason === 'string' ? result.warningReason.trim().slice(0, 240) : '';
    const detectedList = Array.isArray(result.detectedMedicines)
      ? result.detectedMedicines.filter((s): s is string => typeof s === 'string').slice(0, 8)
      : [];

    if (!isReal) {
      return {
        status: 'REJECTED',
        issuedSummary: 'Not recognized as a valid prescription',
        doctorNotes:
          warningText || 'Upload a clear photo showing doctor/clinic details, Rx details, and medicine list.',
        reviewedAt: new Date(),
      };
    }
    if (!isReadable) {
      return {
        status: 'REJECTED',
        issuedSummary: 'Prescription photo is unclear or unreadable',
        doctorNotes:
          warningText || 'Retake the photo in bright light with the full prescription in sharp focus.',
        reviewedAt: new Date(),
      };
    }
    if (isExpired) {
      return {
        status: 'REJECTED',
        issuedSummary: 'Prescription appears expired',
        doctorNotes:
          warningText || 'Please upload a current prescription issued within the valid period.',
        reviewedAt: new Date(),
      };
    }
    if (!matchesExpected) {
      return {
        status: 'REJECTED',
        issuedSummary: expectedMedicineName
          ? `Prescription does not appear to cover ${expectedMedicineName}`
          : 'Medicine mismatch detected',
        doctorNotes:
          warningText ||
          (detectedList.length > 0
            ? `Detected on Rx: ${detectedList.join(', ')}. Upload a prescription covering ${expectedMedicineName}.`
            : `Please upload a prescription that includes ${expectedMedicineName}.`),
        reviewedAt: new Date(),
      };
    }

    return {
      status: 'APPROVED',
      issuedSummary:
        summaryText ||
        (detectedList.length > 0
          ? `Verified · Detected: ${detectedList.join(', ')}`
          : 'Verified readable medical prescription'),
      doctorNotes:
        detectedList.length > 0
          ? `Verified for ordering. Detected medicines: ${detectedList.join(', ')}.`
          : 'Verified as a valid, readable prescription.',
      reviewedAt: new Date(),
    };
  } catch (err) {
    console.error('Automated prescription verification error:', err);
    return {
      status: 'PENDING',
      issuedSummary: 'Verification check paused — retry required',
      doctorNotes:
        'Could not complete instant verification right now. Ordering stays locked until verification succeeds.',
      reviewedAt: null,
    };
  }
}

async function resolveMedicineForOrder(
  medicineId: number | null,
  medicineName: string,
): Promise<(typeof medicines.$inferSelect) | null> {
  if (medicineId && Number.isInteger(medicineId) && medicineId > 0) {
    const [byId] = await withDbRetry(() =>
      db.select().from(medicines).where(eq(medicines.id, medicineId)).limit(1),
    );
    if (byId) return byId;
  }
  const trimmed = medicineName.trim();
  if (!trimmed) return null;
  const [byExact] = await withDbRetry(() =>
    db.select().from(medicines).where(ilike(medicines.name, trimmed)).limit(1),
  );
  if (byExact) return byExact;

  // Match against full catalog so shortened names (e.g. "Amoxicillin" vs "Amoxicillin 500mg") cannot bypass Rx gating
  const allCatalog = await withDbRetry(() => db.select().from(medicines));
  const matches = matchMedicines(trimmed, allCatalog, { minScore: 60, maxResults: 1 });
  return matches[0]?.medicine ?? null;
}

const ALLOWED_RX_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const MAX_RX_FILE_BYTES = 2 * 1024 * 1024; // 2MB

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeadersMiddleware(isProduction));
  app.use(sameOriginCsrfGuard);
  app.use(express.json({ limit: '8mb' }));

  // Explicitly serve medicine catalog & uploaded images in both dev and production
  ensureMedicineUploadDirs();
  app.use(
    '/images/medicines',
    express.static(MEDICINE_IMAGES_DIR, {
      fallthrough: true,
      maxAge: isProduction ? '1d' : 0,
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}uploads${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
        }
      },
    }),
  );

  // Set X-Robots-Tag noindex on admin portal routes (SPA handles auth gate at /admin and alias)
  app.use((req, res, next) => {
    const reqPath = (req.path || '/').replace(/\/+$/, '').toLowerCase() || '/';
    if (
      reqPath === ADMIN_PORTAL_PATH ||
      reqPath.startsWith(`${ADMIN_PORTAL_PATH}/`) ||
      (ADMIN_PORTAL_ALIAS && (reqPath === ADMIN_PORTAL_ALIAS || reqPath.startsWith(`${ADMIN_PORTAL_ALIAS}/`)))
    ) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }
    next();
  });

  // Public health check (no DB probe on boot)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Dedicated patient-only app: catalog & saved searches endpoints below

  // Public symptom & medicine catalog search
  // Real-time Server-Sent Events stream for Admin <-> Patient updates
  app.get('/api/events', async (req, res) => {
    const qToken = typeof req.query['token'] === 'string' ? req.query['token'].trim() : '';
    const headerOrCookieToken = extractRequestAuthToken(req) || '';
    const rawToken = qToken || headerOrCookieToken;
    const session = rawToken ? verifySessionToken(rawToken) : null;
    if (!session) {
      res.status(401).json({ error: 'Unauthorized: Valid session token required for event stream.' });
      return;
    }
    try {
      const revoked = await isTokenRevokedForUser(session.userId, session.iatMs);
      if (revoked) {
        res.status(401).json({ error: 'Unauthorized: Session revoked.', code: 'SESSION_REVOKED' });
        return;
      }
    } catch {
      res.status(503).json({ error: 'Unable to validate session right now.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const clientId = crypto.randomUUID();
    sseClients.set(clientId, { id: clientId, userId: session.userId, role: session.role, res });
    res.write(`data: ${JSON.stringify({ type: 'connected', ts: Date.now() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(clientId);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(clientId);
    });
  });

  app.get('/api/medicines', async (req, res) => {
    try {
      await ensureSeeded();
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      const rxFilter = typeof req.query['rx'] === 'string' ? req.query['rx'] : 'all';

      let rows = await withDbRetry(() => db.select().from(medicines).orderBy(medicines.name));

      if (rxFilter === 'otc') {
        rows = rows.filter((m) => !m.isRxRequired);
      } else if (rxFilter === 'rx') {
        rows = rows.filter((m) => m.isRxRequired);
      }

      if (q) {
        const matches = matchMedicines(q, rows);
        rows = matches.map((m) => m.medicine);
      }

      res.json({ medicines: rows });
    } catch (error) {
      console.error('Failed to search medicines:', error);
      res.status(500).json({ error: 'Unable to search medicines right now.' });
    }
  });

  // ==================== AUTH ROUTES ====================

  // Live username availability check
  app.get('/api/auth/check-username', async (req, res) => {
    try {
      const rawUsername = typeof req.query['username'] === 'string' ? req.query['username'] : '';
      const excludeUserId = req.query['excludeUserId'] ? Number(req.query['excludeUserId']) : undefined;
      const check = validateUsername(rawUsername);
      if (!check.valid) {
        res.json({ available: false, valid: false, error: check.error });
        return;
      }
      const taken = await isUsernameTaken(check.lower, excludeUserId && Number.isInteger(excludeUserId) ? excludeUserId : undefined);
      res.json({
        available: !taken,
        valid: true,
        error: taken ? 'Username already taken' : null,
      });
    } catch (error) {
      console.error('Username check failed:', error);
      res.status(500).json({ error: 'Unable to check username right now.' });
    }
  });

  // Register via Email/Password with strict lowercase email + unique username + email verification token
  const handleRegister = async (req: express.Request, res: express.Response) => {
    try {
      const ip = getClientIp(req);
      const regLimit = checkRateLimit(`register:ip:${ip}`, { windowMs: 15 * 60 * 1000, maxRequests: 10 });
      if (!regLimit.allowed) {
        applyRateLimitHeaders(res, regLimit.retryAfterSeconds);
        res.status(429).json({
          error: `Too many registration attempts. Please try again in ${regLimit.retryAfterSeconds}s.`,
          code: 'RATE_LIMITED',
          retryAfterSeconds: regLimit.retryAfterSeconds,
        });
        return;
      }
      await ensureSeeded();
      const body = req.body ?? {};
      const role = 'PATIENT' as const;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const zodEmail = authEmailFieldSchema.safeParse({ email: typeof body.email === 'string' ? body.email : '' });
      if (!zodEmail.success) {
        const parsedErr = extractEmailZodError(zodEmail.error);
        res.status(400).json({ error: parsedErr.error, code: parsedErr.code, field: 'email' });
        return;
      }
      const emailCheck = validateEmailStrict(body.email);
      const usernameCheck = validateUsername(body.username);
      const password = typeof body.password === 'string' ? body.password : '';
      const passwordCheck = validatePasswordPolicy(password);
      const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const ageCheck = validateAge(body.age);

      if (!name || name.length < 2) {
        res.status(400).json({ error: 'Please enter your full name.', field: 'name' });
        return;
      }
      if (!usernameCheck.valid) {
        res.status(400).json({ error: usernameCheck.error, field: 'username' });
        return;
      }
      if (!emailCheck.valid) {
        res.status(400).json({ error: emailCheck.error, code: emailCheck.code, field: 'email' });
        return;
      }
      if (!passwordCheck.valid) {
        res.status(400).json({ error: passwordCheck.error, field: 'password' });
        return;
      }
      if (!ageCheck.valid) {
        res.status(400).json({ error: ageCheck.error });
        return;
      }

      let normalizedPhone: string | null = null;
      const phoneCountryCode = typeof body.countryCode === 'string' && body.countryCode.trim() ? body.countryCode.trim() : '+91';
      if (rawPhone) {
        const phoneCheck = validateFullPhoneString(rawPhone, phoneCountryCode);
        if (!phoneCheck.valid) {
          res.status(400).json({ error: phoneCheck.error, field: 'phone' });
          return;
        }
        normalizedPhone = phoneCheck.e164;
      }

      const rawEmergency =
        typeof body.emergencyContact === 'string'
          ? body.emergencyContact.trim()
          : typeof body.emergencyPhone === 'string'
            ? body.emergencyPhone.trim()
            : '';
      const emergencyCountryCode =
        typeof body.emergencyCountryCode === 'string' && body.emergencyCountryCode.trim()
          ? body.emergencyCountryCode.trim()
          : phoneCountryCode;
      let normalizedEmergency: string | null = null;
      if (rawEmergency) {
        const emergencyCheck = validateFullPhoneString(rawEmergency, emergencyCountryCode);
        if (!emergencyCheck.valid) {
          res.status(400).json({
            error: `Emergency contact: ${emergencyCheck.error}`,
            field: 'emergencyContact',
          });
          return;
        }
        normalizedEmergency = emergencyCheck.e164;
      }

      const existingEmail = await withDbRetry(() =>
        db
          .select({ id: users.id })
          .from(users)
          .where(sql`lower(${users.email}) = ${emailCheck.normalized}`)
          .limit(1),
      );

      if (existingEmail.length > 0) {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in.',
          code: 'EMAIL_EXISTS',
          field: 'email',
        });
        return;
      }

      const taken = await isUsernameTaken(usernameCheck.lower);
      if (taken) {
        res.status(409).json({ error: 'Username already taken' });
        return;
      }

      const uid = `local_${crypto.randomUUID()}`;
      const passwordHash = hashSecret(password);
      const rawVerifyToken = crypto.randomBytes(24).toString('hex');
      const verifyTokenHash = hashToken(rawVerifyToken);
      const verifyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

      const newUser = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(78123456)`);
        const dup = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.usernameLower, usernameCheck.lower))
          .limit(1);
        if (dup.length > 0) {
          throw new Error('USERNAME_TAKEN');
        }
        const [inserted] = await tx
          .insert(users)
          .values({
            uid,
            email: emailCheck.normalized,
            username: usernameCheck.normalized,
            usernameLower: usernameCheck.lower,
            phone: normalizedPhone,
            passwordHash,
            name,
            role,
            status: 'ACTIVE',
            emailVerified: false,
            emailVerificationTokenHash: verifyTokenHash,
            emailVerificationExpiresAt: verifyExpiresAt,
          })
          .returning({ id: users.id, uid: users.uid, email: users.email, role: users.role });
        await tx.insert(passwordHistory).values({ userId: inserted.id, passwordHash });
        return inserted;
      });

      const preferredLanguage = ['en', 'hi', 'kn'].includes(body.preferredLanguage) ? body.preferredLanguage : 'en';

      await db.insert(patientProfiles).values({
        userId: newUser.id,
        age: ageCheck.value,
        bloodGroup: typeof body.bloodGroup === 'string' && body.bloodGroup.trim() ? body.bloodGroup.trim() : null,
        emergencyContact: normalizedEmergency,
        allergies: typeof body.allergies === 'string' && body.allergies.trim() ? body.allergies.trim() : null,
        preferredLanguage,
        dashboardTemplate: 'clinical',
      });

      const verifyUrl = `${getAppBaseUrl(req)}/?verifyEmailToken=${encodeURIComponent(rawVerifyToken)}`;
      const emailResult = await sendEmailViaResend(
        newUser.email,
        'Verify your MediBridge email',
        `<p>Hello ${escapeHtml(name)},</p><p>Please verify your MediBridge email address by clicking the link below (valid for 24 hours):</p><p><a href="${verifyUrl}">Verify Email Address</a></p>`,
      );

      const token = signSessionToken({
        userId: newUser.id,
        uid: newUser.uid,
        email: newUser.email,
        role,
      });
      const refresh = signRefreshToken({
        userId: newUser.id,
        uid: newUser.uid,
        email: newUser.email,
        role,
      });

      const fullUser = await fetchFullUser(newUser.id);
      setSessionCookie(res, token, req);
      emitSyncEvent('customer_updated', { entityId: newUser.id, patientId: newUser.id, status: 'REGISTERED' });
      logAuthEvent('auth.register_success', { userId: newUser.id, ip: getClientIp(req) });
      res.status(201).json({
        token,
        refreshToken: refresh.token,
        user: fullUser,
        emailVerificationSent: emailResult.ok,
        verificationPreviewUrl: emailResult.ok || isProduction ? undefined : verifyUrl,
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'USERNAME_TAKEN') {
        res.status(409).json({ error: 'Username already taken', field: 'username' });
        return;
      }
      const pgCode = (error as { code?: string; cause?: { code?: string } })?.code ||
        (error as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in.',
          code: 'EMAIL_EXISTS',
          field: 'email',
        });
        return;
      }
      console.error('Registration failed:', error);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  };
  app.post('/api/auth/register', handleRegister);
  app.post('/api/auth/signup', handleRegister);

  // Login via Email (case-insensitive), 10-digit Indian Mobile, or Username + Password
  app.post('/api/auth/login', async (req, res) => {
    const ip = getClientIp(req);
    try {
      const ipLimit = checkRateLimit(`login:ip:${ip}`, { windowMs: 15 * 60 * 1000, maxRequests: 30 });
      if (!ipLimit.allowed) {
        applyRateLimitHeaders(res, ipLimit.retryAfterSeconds);
        logAuthEvent('auth.login_rate_limited', { scope: 'ip', ip, retryAfterSeconds: ipLimit.retryAfterSeconds });
        res.status(429).json({
          error: `Too many sign-in attempts. Please wait ${ipLimit.retryAfterSeconds}s and try again.`,
          code: 'RATE_LIMITED',
          retryAfterSeconds: ipLimit.retryAfterSeconds,
        });
        return;
      }

      await ensureSeeded();
      const rawIdentifierInput = String(req.body?.identifier ?? req.body?.email ?? '');
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const rememberMe = req.body?.rememberMe !== false;

      if (!rawIdentifierInput.trim() || !password) {
        res.status(400).json({ error: 'Email, mobile number, or username and password are required.' });
        return;
      }

      if (rawIdentifierInput.trim().includes('@')) {
        const zodLoginEmail = authEmailFieldSchema.safeParse({ email: rawIdentifierInput });
        if (!zodLoginEmail.success) {
          const parsedErr = extractEmailZodError(zodLoginEmail.error);
          res.status(400).json({
            error: parsedErr.error,
            code: parsedErr.code,
            field: 'identifier',
          });
          return;
        }
      }

      const idCheck = validateLoginIdentifier(rawIdentifierInput);
      if (!idCheck.valid) {
        res.status(400).json({
          error: idCheck.error,
          code: idCheck.code,
          field: 'identifier',
        });
        return;
      }

      const acctKey = `login:acct:${idCheck.normalized}`;
      const ipAcctKey = `login:ip_acct:${ip}:${idCheck.normalized}`;
      const acctLimit = checkRateLimit(acctKey, { windowMs: 15 * 60 * 1000, maxRequests: 15 });
      const ipAcctLimit = checkRateLimit(ipAcctKey, { windowMs: 15 * 60 * 1000, maxRequests: 10 });
      if (!acctLimit.allowed || !ipAcctLimit.allowed) {
        const retryAfterSeconds = Math.max(acctLimit.retryAfterSeconds, ipAcctLimit.retryAfterSeconds);
        applyRateLimitHeaders(res, retryAfterSeconds);
        logAuthEvent('auth.login_locked', {
          ip,
          identifierKind: idCheck.kind,
          identifier: maskIdentifierForLog(idCheck.normalized),
          retryAfterSeconds,
        });
        res.status(429).json({
          error: `Too many failed attempts. Please wait ${retryAfterSeconds}s before trying again.`,
          code: 'ACCOUNT_LOCKED',
          retryAfterSeconds,
        });
        return;
      }

      const [userRow] = await withDbRetry(() =>
        db
          .select()
          .from(users)
          .where(
            idCheck.kind === 'email'
              ? sql`lower(${users.email}) = ${idCheck.normalized}`
              : idCheck.kind === 'phone'
                ? or(eq(users.phone, idCheck.phoneE164!), eq(users.phone, idCheck.phoneDigits!))
                : or(eq(users.usernameLower, idCheck.normalized), sql`lower(${users.email}) = ${idCheck.normalized}`),
          )
          .limit(1),
      );

      // Always execute a scrypt verification to prevent timing-based account enumeration
      const passwordOk = userRow?.passwordHash
        ? verifySecret(password, userRow.passwordHash)
        : (verifySecret(password, DUMMY_PASSWORD_HASH), false);

      if (!userRow || !passwordOk) {
        const ipFail = recordAuthFailure(ipAcctKey, { freeAttempts: 5, baseLockMs: 30_000, maxLockMs: 15 * 60 * 1000 });
        recordAuthFailure(acctKey, { freeAttempts: 8, baseLockMs: 30_000, maxLockMs: 15 * 60 * 1000 });
        logAuthEvent('auth.login_failed', {
          reason: !userRow ? 'not_found' : !userRow.passwordHash ? 'no_password_set' : 'invalid_password',
          identifierKind: idCheck.kind,
          identifier: maskIdentifierForLog(idCheck.normalized),
          ip,
          locked: ipFail.locked,
          failures: ipFail.failures,
        });
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      if (userRow.status === 'SUSPENDED') {
        logAuthEvent('auth.login_blocked_suspended', { userId: userRow.id, ip });
        res.status(403).json({ error: 'Your account has been suspended. Please contact the administrator.' });
        return;
      }

      clearAuthFailures(acctKey);
      clearAuthFailures(ipAcctKey);

      // Transparently upgrade legacy scrypt hashes to current memory-hard format
      if (userRow.passwordHash && isLegacyPasswordHash(userRow.passwordHash)) {
        try {
          const upgradedHash = hashSecret(password);
          await db.transaction(async (tx) => {
            await tx.update(users).set({ passwordHash: upgradedHash }).where(eq(users.id, userRow.id));
            await tx.insert(passwordHistory).values({ userId: userRow.id, passwordHash: upgradedHash });
          });
        } catch (upgradeErr) {
          console.warn('Password hash upgrade skipped:', upgradeErr instanceof Error ? upgradeErr.message : upgradeErr);
        }
      }

      // Strict portal isolation: Admin accounts cannot sign in via the Patient portal
      if (userRow.role === 'ADMIN') {
        recordAuthFailure(ipAcctKey, { freeAttempts: 5, baseLockMs: 30_000, maxLockMs: 15 * 60 * 1000 });
        logAuthEvent('auth.login_blocked_admin_on_patient_portal', { userId: userRow.id, ip });
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const sessionRole = 'PATIENT' as const;
      const token = signSessionToken({
        userId: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        role: sessionRole,
        portal: 'patient',
      });
      const refresh = signRefreshToken(
        {
          userId: userRow.id,
          uid: userRow.uid,
          email: userRow.email,
          role: sessionRole,
          portal: 'patient',
        },
        rememberMe ? 24 * 7 : 24,
      );

      logAuthEvent('auth.login_success', {
        userId: userRow.id,
        role: sessionRole,
        portal: 'patient',
        identifierKind: idCheck.kind,
        ip,
      });
      const fullUser = await fetchFullUser(userRow.id);
      setSessionCookie(res, token, req, rememberMe ? 60 * 60 * 24 * 7 : 60 * 60 * 24);
      res.json({ token, refreshToken: refresh.token, user: fullUser });
    } catch (error) {
      logAuthEvent('auth.login_error', {
        ip,
        message: error instanceof Error ? error.message : 'unknown_error',
      });
      res.status(500).json({ error: 'Sign in failed. Please try again.' });
    }
  });

  // Rotate short-lived access token using a valid single-use rotating refresh token
  app.post('/api/auth/refresh', async (req, res) => {
    const ip = getClientIp(req);
    const limit = checkRateLimit(`refresh:ip:${ip}`, { windowMs: 60 * 1000, maxRequests: 30 });
    if (!limit.allowed) {
      applyRateLimitHeaders(res, limit.retryAfterSeconds);
      res.status(429).json({ error: 'Too many refresh requests.', code: 'RATE_LIMITED' });
      return;
    }

    try {
      const rawRefresh = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
      const payload = rawRefresh ? verifyRefreshToken(rawRefresh) : null;
      if (!payload) {
        res.status(401).json({ error: 'Invalid or expired refresh token.', code: 'REFRESH_INVALID' });
        return;
      }

      const [dbUser, revoked] = await Promise.all([
        withDbRetry(() =>
          db
            .select({ id: users.id, uid: users.uid, email: users.email, role: users.role, status: users.status })
            .from(users)
            .where(eq(users.id, payload.userId))
            .limit(1),
        ).then((rows) => rows[0]),
        isTokenRevokedForUser(payload.userId, payload.iatMs),
      ]);

      if (!dbUser || dbUser.status === 'SUSPENDED' || revoked) {
        res.status(401).json({ error: 'Session is no longer valid. Please sign in again.', code: 'SESSION_REVOKED' });
        return;
      }

      // Single-use refresh token rotation check
      const usedKey = getConsumedRefreshKey(payload.jti);
      const inserted = await db
        .insert(systemSettings)
        .values({ key: usedKey, value: String(payload.exp), updatedAt: new Date() })
        .onConflictDoNothing()
        .returning({ key: systemSettings.key });

      if (inserted.length === 0) {
        // Possible replay of rotated refresh token — revoke all sessions for this user as a precaution
        await revokeUserSessions(db, dbUser.id);
        logAuthEvent('auth.refresh_replay_detected', { userId: dbUser.id, ip });
        res.status(401).json({ error: 'Session token reuse detected. Please sign in again.', code: 'SESSION_REVOKED' });
        return;
      }

      const role = dbUser.role === 'ADMIN' ? ('ADMIN' as const) : ('PATIENT' as const);
      const portal: 'patient' | 'admin' =
        payload.portal === 'admin' || (payload.portal === undefined && role === 'ADMIN')
          ? 'admin'
          : 'patient';
      if ((portal === 'patient' && role === 'ADMIN') || (portal === 'admin' && role !== 'ADMIN')) {
        res.status(403).json({ error: 'Please use the correct portal for this account.', code: 'PORTAL_MISMATCH' });
        return;
      }
      const nextAccess = signSessionToken({
        userId: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        role,
        portal,
      });
      const nextRefresh = signRefreshToken({
        userId: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        role,
        portal,
      });

      setSessionCookie(res, nextAccess, req);
      res.json({ token: nextAccess, refreshToken: nextRefresh.token });
    } catch (error) {
      console.error('Token refresh failed:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to refresh session.' });
    }
  });

  // Server-side logout: revokes all active access & refresh tokens for the signed-in user and clears HttpOnly cookie
  app.post('/api/auth/logout', async (req: AuthRequest, res) => {
    try {
      const token = extractRequestAuthToken(req);
      let revokedUserId: number | null = null;
      if (token && token.startsWith('mb.')) {
        const payload = verifySessionToken(token);
        if (payload?.userId) {
          revokedUserId = payload.userId;
        }
      }
      if (!revokedUserId) {
        const rawRefresh = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
        if (rawRefresh.startsWith('mbr.')) {
          const rPayload = verifyRefreshToken(rawRefresh);
          if (rPayload?.userId) {
            revokedUserId = rPayload.userId;
          }
        }
      }
      if (revokedUserId) {
        await revokeUserSessions(db, revokedUserId);
        logAuthEvent('auth.logout', { userId: revokedUserId, ip: getClientIp(req) });
      }
      clearSessionCookie(res, req);
      res.json({ ok: true });
    } catch (error) {
      clearSessionCookie(res, req);
      console.error('Logout revocation failed:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to complete sign out.' });
    }
  });

  // Verify email address using single-use token (atomic redemption with clear error codes)
  app.post('/api/auth/verify-email', async (req, res) => {
    try {
      const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!rawToken || rawToken.length < 16) {
        res.status(400).json({ error: 'Invalid email verification link.', code: 'TOKEN_MISSING' });
        return;
      }
      const tokenHash = hashToken(rawToken);
      const [userRow] = await withDbRetry(() =>
        db
          .select({
            id: users.id,
            emailVerified: users.emailVerified,
            emailVerificationExpiresAt: users.emailVerificationExpiresAt,
          })
          .from(users)
          .where(eq(users.emailVerificationTokenHash, tokenHash))
          .limit(1),
      );

      if (!userRow) {
        res.status(400).json({
          error: 'This verification link is invalid or has already been used.',
          code: 'TOKEN_INVALID_OR_USED',
        });
        return;
      }
      if (!userRow.emailVerificationExpiresAt || userRow.emailVerificationExpiresAt.getTime() < Date.now()) {
        res.status(400).json({
          error: 'This verification link has expired. Request a new verification email.',
          code: 'TOKEN_EXPIRED',
        });
        return;
      }

      const [updated] = await withDbRetry(() =>
        db
          .update(users)
          .set({
            emailVerified: true,
            emailVerificationTokenHash: null,
            emailVerificationExpiresAt: null,
          })
          .where(and(eq(users.id, userRow.id), eq(users.emailVerificationTokenHash, tokenHash)))
          .returning({ id: users.id }),
      );

      if (!updated) {
        res.status(400).json({
          error: 'This verification link has already been used.',
          code: 'TOKEN_INVALID_OR_USED',
        });
        return;
      }

      res.json({ verified: true, message: 'Email verified successfully.' });
    } catch (error) {
      console.error('Email verification failed:', error);
      res.status(500).json({ error: 'Unable to verify email right now.', code: 'VERIFY_ERROR' });
    }
  });

  // Resend verification email link for logged-in user (60s cooldown)
  app.post('/api/auth/resend-verification', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    try {
      const userId = req.auth!.userId!;
      const cooldownKey = `verify_email:${userId}`;
      const waitSec = getCooldownRemainingSeconds(cooldownKey);
      if (waitSec > 0) {
        res.status(429).json({
          error: `Please wait ${waitSec} seconds before requesting another verification link.`,
          code: 'COOLDOWN_ACTIVE',
          retryAfterSeconds: waitSec,
        });
        return;
      }

      const [userRow] = await withDbRetry(() => db.select().from(users).where(eq(users.id, userId)).limit(1));
      if (!userRow) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (userRow.emailVerified) {
        res.json({ alreadyVerified: true, message: 'Your email is already verified.' });
        return;
      }
      const rawVerifyToken = crypto.randomBytes(24).toString('hex');
      await withDbRetry(() =>
        db
          .update(users)
          .set({
            emailVerificationTokenHash: hashToken(rawVerifyToken),
            emailVerificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          })
          .where(eq(users.id, userId)),
      );
      setCooldown(cooldownKey, 60);

      const verifyUrl = `${getAppBaseUrl(req)}/?verifyEmailToken=${encodeURIComponent(rawVerifyToken)}`;
      const emailResult = await sendEmailViaResend(
        userRow.email,
        'Verify your MediBridge email',
        `<p>Hello ${escapeHtml(userRow.name)},</p><p>Click below to verify your email (valid for 24 hours):</p><p><a href="${verifyUrl}">Verify Email Address</a></p>`,
      );
      res.json({
        sent: true,
        delivery: emailResult.ok ? 'email' : 'preview',
        reason: emailResult.ok ? undefined : emailResult.reason,
        retryAfterSeconds: 60,
        verificationPreviewUrl: emailResult.ok || isProduction ? undefined : verifyUrl,
        message: emailResult.ok
          ? 'Verification link sent to your email address.'
          : emailResult.reason === 'not_configured'
            ? isProduction
              ? 'Email delivery is currently unavailable. Please contact support.'
              : 'Email delivery is not configured here. Use the verification link below to verify your email now.'
            : emailResult.reason === 'sandbox_restricted'
              ? 'Resend is in testing mode (only sends to your verified Resend account email until a domain is verified at resend.com/domains). Use the verification link below now.'
              : 'Email delivery failed (check server logs for details). Use the verification link below to verify your email now.',
      });
    } catch (error) {
      console.error('Resend verification failed:', error);
      res.status(500).json({ error: 'Unable to send verification link.' });
    }
  });

  // Request Phone OTP (real Twilio SMS when configured, honest sandbox fallback in non-production)
  app.post('/api/auth/otp/request', async (req, res) => {
    try {
      const phone = normalizeOtpPhone(req.body?.phone);
      const role = 'PATIENT' as const;

      if (!phone || phone.replace(/\D/g, '').length < 10) {
        res.status(400).json({
          error: 'Enter a valid phone number including country code (e.g., +91 9876543210).',
          code: 'OTP_INVALID_PHONE',
          field: 'phone',
        });
        return;
      }

      const cooldownKey = `otp_sms:${phone}`;
      const waitSec = getCooldownRemainingSeconds(cooldownKey);
      if (waitSec > 0) {
        res.status(429).json({
          error: `Please wait ${waitSec} seconds before requesting a new OTP.`,
          code: 'COOLDOWN_ACTIVE',
          retryAfterSeconds: waitSec,
        });
        return;
      }

      const code = String(crypto.randomInt(100000, 1000000));
      const codeHash = hashSecret(code);
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      await withDbRetry(() =>
        db.transaction(async (tx) => {
          await tx
            .update(otpChallenges)
            .set({ consumed: true })
            .where(and(eq(otpChallenges.phone, phone), eq(otpChallenges.consumed, false)));
          await tx.insert(otpChallenges).values({
            phone,
            codeHash,
            role,
            expiresAt,
          });
        }),
      );
      setCooldown(cooldownKey, 30);

      const twilioSid = process.env['TWILIO_ACCOUNT_SID']?.trim();
      const twilioToken = process.env['TWILIO_AUTH_TOKEN']?.trim();
      const twilioFrom = process.env['TWILIO_FROM_NUMBER']?.trim();
      const twilioMessagingServiceSid = process.env['TWILIO_MESSAGING_SERVICE_SID']?.trim();

      if (
        twilioSid &&
        twilioToken &&
        (twilioFrom || twilioMessagingServiceSid) &&
        twilioSid.startsWith('AC')
      ) {
        try {
          const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`;
          const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
          const params = new URLSearchParams({
            To: phone,
            Body: `Your MediBridge verification code is ${code}. It expires in 5 minutes.`,
          });
          if (twilioMessagingServiceSid && twilioMessagingServiceSid.startsWith('MG')) {
            params.set('MessagingServiceSid', twilioMessagingServiceSid);
          } else if (twilioFrom) {
            params.set('From', twilioFrom);
          }
          const smsRes = await fetch(twilioUrl, {
            method: 'POST',
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: params.toString(),
            signal: AbortSignal.timeout(10_000),
          });
          if (smsRes.ok) {
            res.json({
              sent: true,
              delivery: 'sms',
              retryAfterSeconds: 30,
              message: 'Verification code sent via SMS.',
            });
            return;
          }
          const errBody = await smsRes.json().catch(() => ({})) as { code?: number; message?: string };
          const twilioCode = errBody.code;
          const isTrialRestriction = twilioCode === 572002 || twilioCode === 21608;
          if (isTrialRestriction) {
            console.warn(
              `[Twilio] Trial restriction (${smsRes.status} ${twilioCode}): fallback triggered for ${phone.slice(0, 4)}***${phone.slice(-2)}.`,
            );
            if (isProduction) {
              res.status(503).json({
                error: 'SMS delivery is restricted by Twilio trial limits for this number.',
                code: 'SMS_TRIAL_RESTRICTED',
              });
              return;
            }
            res.json({
              sent: true,
              delivery: 'sandbox',
              retryAfterSeconds: 30,
              sandboxCode: code,
              message:
                twilioCode === 572002
                  ? `Twilio trial account restriction: your sender number is not assigned to ${phone} as a verified recipient in the Twilio Console (or upgrade your Twilio account to send live SMS). Use the preview code below to verify your sign-in.`
                  : `Twilio trial account restriction: ${phone} is not yet verified in Twilio Console (or upgrade your Twilio account). Use the preview code below to verify your sign-in.`,
            });
            return;
          }
          console.error('[Twilio] SMS dispatch failed:', smsRes.status, twilioCode ?? '');
          const reason = twilioCode ? `Twilio error ${twilioCode}` : `HTTP ${smsRes.status}`;
          if (isProduction) {
            res.status(502).json({
              error: `SMS delivery failed (${reason}). Please try again shortly.`,
              code: 'SMS_PROVIDER_ERROR',
            });
            return;
          }
          const safeDetail = twilioCode === 20003
            ? 'authentication failed — check TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN'
            : (errBody.message ? errBody.message.replace(/AC[0-9a-fA-F]{32}/g, 'AC***') : '');
          res.json({
            sent: true,
            delivery: 'sandbox',
            retryAfterSeconds: 30,
            sandboxCode: code,
            message: `SMS delivery could not reach ${phone} (${reason}${safeDetail ? `: ${safeDetail}` : ''}). Use the preview code below to verify your sign-in.`,
          });
          return;
        } catch (smsErr) {
          console.error('[Twilio] Network/timeout error:', smsErr instanceof Error ? smsErr.message : smsErr);
          if (isProduction) {
            res.status(504).json({
              error: 'SMS gateway timed out. Please try again.',
              code: 'SMS_TIMEOUT',
            });
            return;
          }
          res.json({
            sent: true,
            delivery: 'sandbox',
            retryAfterSeconds: 30,
            sandboxCode: code,
            message: 'Could not reach SMS provider. Use the preview verification code below to verify your sign-in.',
          });
          return;
        }
      }

      if (isProduction) {
        res.status(503).json({
          error: 'SMS gateway is not configured in this environment.',
          code: 'SMS_NOT_CONFIGURED',
        });
        return;
      }

      res.json({
        sent: true,
        delivery: 'sandbox',
        retryAfterSeconds: 30,
        sandboxCode: code,
        message:
          'SMS gateway is not configured in this environment. Use the preview verification code below to test sign-in (configure TWILIO_* in .env for live SMS).',
      });
    } catch (error) {
      console.error('OTP request failed:', error);
      res.status(500).json({ error: 'Could not process OTP request.', code: 'OTP_REQUEST_FAILED' });
    }
  });

  // Verify Phone OTP (consistent E.164 normalization, atomic consumption, structured error codes)
  app.post('/api/auth/otp/verify', async (req, res) => {
    try {
      await ensureSeeded();
      const phone = normalizeOtpPhone(req.body?.phone);
      const code = typeof req.body?.code === 'string' ? req.body.code.replace(/\D/g, '') : '';

      if (!phone || code.length !== 6) {
        res.status(400).json({
          error: 'Enter your phone number and 6-digit verification code.',
          code: 'OTP_INVALID_INPUT',
        });
        return;
      }

      const [challenge] = await withDbRetry(() =>
        db
          .select()
          .from(otpChallenges)
          .where(and(eq(otpChallenges.phone, phone), eq(otpChallenges.consumed, false)))
          .orderBy(desc(otpChallenges.createdAt))
          .limit(1),
      );

      if (!challenge) {
        res.status(401).json({
          error: 'Verification code not found or already used. Click Send OTP to request a new code.',
          code: 'OTP_NOT_FOUND',
        });
        return;
      }

      if (challenge.expiresAt.getTime() < Date.now()) {
        res.status(401).json({
          error: 'Verification code has expired. Click Send OTP to request a new code.',
          code: 'OTP_EXPIRED',
        });
        return;
      }

      if (challenge.attempts >= 5) {
        res.status(429).json({
          error: 'Too many invalid attempts. Request a new code.',
          code: 'OTP_MAX_ATTEMPTS',
        });
        return;
      }

      if (!verifySecret(code, challenge.codeHash)) {
        const nextAttempts = challenge.attempts + 1;
        await db
          .update(otpChallenges)
          .set({ attempts: nextAttempts })
          .where(eq(otpChallenges.id, challenge.id));
        const attemptsRemaining = Math.max(0, 5 - nextAttempts);
        res.status(401).json({
          error:
            attemptsRemaining > 0
              ? `Incorrect verification code. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`
              : 'Too many invalid attempts. Please request a new code.',
          code: attemptsRemaining > 0 ? 'OTP_INCORRECT' : 'OTP_MAX_ATTEMPTS',
          attemptsRemaining,
        });
        return;
      }

      const [consumedRow] = await db
        .update(otpChallenges)
        .set({ consumed: true })
        .where(and(eq(otpChallenges.id, challenge.id), eq(otpChallenges.consumed, false)))
        .returning({ id: otpChallenges.id });

      if (!consumedRow) {
        res.status(401).json({
          error: 'This verification code has already been used. Request a new code.',
          code: 'OTP_NOT_FOUND',
        });
        return;
      }

      const phoneDigits = phone.replace(/\D/g, '');
      const last10 = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : phoneDigits;

      const allWithPhone = await db
        .select()
        .from(users)
        .where(sql`${users.phone} is not null`);

      const existingUser = allWithPhone.find((u) => {
        const uDigits = (u.phone ?? '').replace(/\D/g, '');
        if (!uDigits) return false;
        if (uDigits === phoneDigits) return true;
        return last10.length === 10 && uDigits.length >= 10 && uDigits.slice(-10) === last10;
      });

      if (!existingUser) {
        const phoneVerifyToken = signPhoneVerifyToken(phone, 'PATIENT');
        res.json({
          needsOnboarding: true,
          phone,
          role: 'PATIENT',
          phoneVerifyToken,
        });
        return;
      }

      if (existingUser.role === 'ADMIN') {
        res.status(403).json({ error: 'Please use the correct portal for this account.', code: 'PORTAL_MISMATCH' });
        return;
      }

      const token = signSessionToken({
        userId: existingUser.id,
        uid: existingUser.uid,
        email: existingUser.email,
        role: 'PATIENT',
        portal: 'patient',
      });

      const fullUser = await fetchFullUser(existingUser.id);
      res.json({ needsOnboarding: false, token, user: fullUser });
    } catch (error) {
      console.error('OTP verify failed:', error);
      res.status(500).json({ error: 'Could not verify code.', code: 'OTP_VERIFY_FAILED' });
    }
  });

  // Complete registration for first-time Phone OTP users after OTP verification
  app.post('/api/auth/otp/complete-signup', async (req, res) => {
    try {
      await ensureSeeded();
      const body = req.body ?? {};
      const verifyToken = typeof body.phoneVerifyToken === 'string' ? body.phoneVerifyToken : '';
      const verified = verifyPhoneVerifyToken(verifyToken);

      if (!verified) {
        res.status(401).json({
          error: 'Phone verification expired. Please request a new OTP.',
          code: 'PHONE_VERIFY_EXPIRED',
        });
        return;
      }

      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const emailCheck = validateEmailStrict(body.email);
      const role = 'PATIENT' as const;

      if (!name || name.length < 2) {
        res.status(400).json({ error: 'Please enter your full name.', field: 'name' });
        return;
      }
      if (!emailCheck.valid) {
        res.status(400).json({ error: emailCheck.error, code: emailCheck.code, field: 'email' });
        return;
      }
      const email = emailCheck.normalized;

      const [existingEmail] = await db
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${email}`)
        .limit(1);

      if (existingEmail) {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in with Email & Password or Google.',
          code: 'EMAIL_EXISTS',
          field: 'email',
        });
        return;
      }

      const ageCheck = validateAge(body.age);
      if (!ageCheck.valid) {
        res.status(400).json({ error: ageCheck.error, field: 'age' });
        return;
      }
      const rawOtpEmergency =
        typeof body.emergencyContact === 'string'
          ? body.emergencyContact.trim()
          : typeof body.emergencyPhone === 'string'
            ? body.emergencyPhone.trim()
            : '';
      let normalizedOtpEmergency: string | null = null;
      if (rawOtpEmergency) {
        const emCheck = validateFullPhoneString(
          rawOtpEmergency,
          typeof body.emergencyCountryCode === 'string' && body.emergencyCountryCode.trim()
            ? body.emergencyCountryCode.trim()
            : '+91',
        );
        if (!emCheck.valid) {
          res.status(400).json({ error: `Emergency contact: ${emCheck.error}`, field: 'emergencyContact' });
          return;
        }
        normalizedOtpEmergency = emCheck.e164;
      }

      const uid = `otp_${crypto.randomUUID()}`;
      const [newUser] = await db
        .insert(users)
        .values({
          uid,
          email,
          phone: verified.phone,
          passwordHash: null,
          name,
          role,
        })
        .returning({ id: users.id, uid: users.uid, email: users.email });

      const ageNum = ageCheck.value;
      const preferredLanguage = ['en', 'hi', 'kn'].includes(body.preferredLanguage) ? body.preferredLanguage : 'en';

      await db.insert(patientProfiles).values({
        userId: newUser.id,
        age: ageNum,
        bloodGroup: typeof body.bloodGroup === 'string' && body.bloodGroup.trim() ? body.bloodGroup.trim() : null,
        emergencyContact: normalizedOtpEmergency,
        preferredLanguage,
        dashboardTemplate: 'clinical',
      });

      const token = signSessionToken({
        userId: newUser.id,
        uid: newUser.uid,
        email: newUser.email,
        role,
      });

      const fullUser = await fetchFullUser(newUser.id);
      res.status(201).json({ token, user: fullUser });
    } catch (error) {
      const pgCode = (error as { code?: string; cause?: { code?: string } })?.code
        || (error as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in with Email & Password or Google.',
          code: 'EMAIL_EXISTS',
          field: 'email',
        });
        return;
      }
      console.error('OTP signup completion failed:', error);
      res.status(500).json({ error: 'Unable to complete phone sign-up.' });
    }
  });

  // Current user status (supports both Firebase Google users and session users)
  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      if (!req.auth) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      if (req.auth.userId === null) {
        res.json({
          needsOnboarding: true,
          firebaseUser: {
            uid: req.auth.uid,
            email: req.auth.email,
            name: req.auth.name ?? '',
          },
          user: null,
        });
        return;
      }

      const requestedPortal = String(req.headers['x-auth-portal'] || req.query['portal'] || '').toLowerCase();
      const fullUser = await fetchFullUser(req.auth.userId);
      if (fullUser) {
        if (requestedPortal === 'patient' && fullUser.role === 'ADMIN') {
          res.status(403).json({ error: 'Please use the correct portal for this account.', code: 'PORTAL_MISMATCH' });
          return;
        }
        if (requestedPortal === 'admin' && fullUser.role !== 'ADMIN') {
          res.status(403).json({ error: 'Please use the correct portal for this account.', code: 'PORTAL_MISMATCH' });
          return;
        }
      }
      res.json({ needsOnboarding: false, user: fullUser });
    } catch (error) {
      console.error('Failed to load profile:', error);
      res.status(500).json({ error: 'Unable to load account profile.' });
    }
  });

  // Complete profile onboarding for Google Sign-In users
  app.post('/api/auth/onboard', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      if (!req.auth) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      if (req.auth.userId !== null) {
        const fullUser = await fetchFullUser(req.auth.userId);
        res.json({ user: fullUser });
        return;
      }

      const body = req.body ?? {};
      const role = 'PATIENT' as const;
      const name = typeof body.name === 'string' && body.name.trim()
        ? body.name.trim()
        : (req.auth.name || 'MediBridge User');
      const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
      const onboardCountryCode = typeof body.countryCode === 'string' && body.countryCode.trim() ? body.countryCode.trim() : '+91';
      let phone: string | null = null;
      if (rawPhone) {
        const phoneCheck = validateFullPhoneString(rawPhone, onboardCountryCode);
        if (!phoneCheck.valid) {
          res.status(400).json({ error: phoneCheck.error, field: 'phone' });
          return;
        }
        phone = phoneCheck.e164;
      }
      const rawOnboardEmergency =
        typeof body.emergencyContact === 'string'
          ? body.emergencyContact.trim()
          : typeof body.emergencyPhone === 'string'
            ? body.emergencyPhone.trim()
            : '';
      const onboardEmergencyCode =
        typeof body.emergencyCountryCode === 'string' && body.emergencyCountryCode.trim()
          ? body.emergencyCountryCode.trim()
          : onboardCountryCode;
      let onboardEmergency: string | null = null;
      if (rawOnboardEmergency) {
        const emCheck = validateFullPhoneString(rawOnboardEmergency, onboardEmergencyCode);
        if (!emCheck.valid) {
          res.status(400).json({ error: `Emergency contact: ${emCheck.error}`, field: 'emergencyContact' });
          return;
        }
        onboardEmergency = emCheck.e164;
      }
      const ageCheck = validateAge(body.age);
      if (!ageCheck.valid) {
        res.status(400).json({ error: ageCheck.error });
        return;
      }
      let usernameVal: string | null = null;
      let usernameLowerVal: string | null = null;
      if (typeof body.username === 'string' && body.username.trim()) {
        const uCheck = validateUsername(body.username);
        if (!uCheck.valid) {
          res.status(400).json({ error: uCheck.error });
          return;
        }
        if (await isUsernameTaken(uCheck.lower)) {
          res.status(409).json({ error: 'Username already taken' });
          return;
        }
        usernameVal = uCheck.normalized;
        usernameLowerVal = uCheck.lower;
      }
      const email = req.auth.email.trim().toLowerCase();

      if (!email) {
        res.status(400).json({ error: 'Signed-in Google account must provide an email.' });
        return;
      }

      // Check if an account with the same email already exists (link Firebase UID)
      const [existingByEmail] = await withDbRetry(() =>
        db
          .select()
          .from(users)
          .where(sql`lower(${users.email}) = ${email}`)
          .limit(1),
      );

      if (existingByEmail) {
        if (existingByEmail.status === 'SUSPENDED') {
          res.status(403).json({ error: 'Your account has been suspended. Please contact the administrator.' });
          return;
        }
        await withDbRetry(() =>
          db
            .update(users)
            .set({ uid: req.auth!.uid, emailVerified: true })
            .where(eq(users.id, existingByEmail.id)),
        );
        const fullUser = await fetchFullUser(existingByEmail.id);
        res.json({ user: fullUser });
        return;
      }

      const [created] = await withDbRetry(() =>
        db
          .insert(users)
          .values({
            uid: req.auth!.uid,
            email,
            username: usernameVal,
            usernameLower: usernameLowerVal,
            phone,
            name,
            role,
            status: 'ACTIVE',
            emailVerified: true,
          })
          .returning({ id: users.id }),
      );

      const preferredLanguage = ['en', 'hi', 'kn'].includes(body.preferredLanguage) ? body.preferredLanguage : 'en';

      await withDbRetry(() =>
        db.insert(patientProfiles).values({
          userId: created.id,
          age: ageCheck.value,
          bloodGroup: typeof body.bloodGroup === 'string' && body.bloodGroup.trim() ? body.bloodGroup.trim() : null,
          emergencyContact: onboardEmergency,
          allergies: typeof body.allergies === 'string' && body.allergies.trim() ? body.allergies.trim() : null,
          preferredLanguage,
          dashboardTemplate: 'clinical',
        }),
      );

      const fullUser = await fetchFullUser(created.id);
      res.status(201).json({ user: fullUser });
    } catch (error) {
      console.error('Onboarding failed:', error);
      res.status(500).json({ error: 'Unable to finish profile setup.' });
    }
  });

  // Update patient profile (username uniqueness, lowercase email rule, phone validation, age max 100, avatar)
  const handleProfileUpdate = async (req: AuthRequest, res: express.Response) => {
    try {
      const userId = req.auth!.userId!;
      const body = req.body ?? {};
      const update: Partial<typeof patientProfiles.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (body.bloodGroup !== undefined) update.bloodGroup = String(body.bloodGroup || '').trim() || null;
      if (body.emergencyContact !== undefined || body.emergencyPhone !== undefined) {
        const rawEmergency = String(body.emergencyContact ?? body.emergencyPhone ?? '').trim();
        if (!rawEmergency) {
          update.emergencyContact = null;
        } else {
          const emCode =
            typeof body.emergencyCountryCode === 'string' && body.emergencyCountryCode.trim()
              ? body.emergencyCountryCode.trim()
              : typeof body.countryCode === 'string' && body.countryCode.trim()
                ? body.countryCode.trim()
                : '+91';
          const emCheck = validateFullPhoneString(rawEmergency, emCode);
          if (!emCheck.valid) {
            res.status(400).json({ error: `Emergency contact: ${emCheck.error}`, field: 'emergencyContact' });
            return;
          }
          update.emergencyContact = emCheck.e164;
        }
      }
      if (body.allergies !== undefined) update.allergies = String(body.allergies || '').trim() || null;
      if (body.age !== undefined) {
        const ageCheck = validateAge(body.age);
        if (!ageCheck.valid) {
          res.status(400).json({ error: ageCheck.error });
          return;
        }
        update.age = ageCheck.value;
      }
      if (body.assignedDoctorId !== undefined) {
        update.assignedDoctorId = body.assignedDoctorId ? Number(body.assignedDoctorId) : null;
      }

      if (['en', 'hi', 'kn'].includes(body.preferredLanguage)) {
        update.preferredLanguage = body.preferredLanguage;
      }
      if (['clinical', 'compact', 'focus'].includes(body.dashboardTemplate)) {
        update.dashboardTemplate = body.dashboardTemplate;
      }

      const userUpdate: Partial<typeof users.$inferInsert> = {};
      if (typeof body.name === 'string') {
        const trimmedName = body.name.trim();
        if (trimmedName.length < 2) {
          res.status(400).json({ error: 'Full name must be at least 2 characters.' });
          return;
        }
        userUpdate.name = trimmedName.slice(0, 100);
      }
      if (body.email !== undefined && body.email !== null && String(body.email).trim() !== '') {
        const emailCheck = validateEmailStrict(String(body.email));
        if (!emailCheck.valid) {
          res.status(400).json({ error: emailCheck.error, code: emailCheck.code, field: 'email' });
          return;
        }
        const dupEmail = await withDbRetry(() =>
          db
            .select({ id: users.id })
            .from(users)
            .where(and(sql`lower(${users.email}) = ${emailCheck.normalized}`, ne(users.id, userId)))
            .limit(1),
        );
        if (dupEmail.length > 0) {
          res.status(409).json({
            error: 'An account with this email already exists.',
            code: 'EMAIL_EXISTS',
            field: 'email',
          });
          return;
        }
        userUpdate.email = emailCheck.normalized;
      }
      if (body.username !== undefined && body.username !== null && String(body.username).trim() !== '') {
        const uCheck = validateUsername(body.username);
        if (!uCheck.valid) {
          res.status(400).json({ error: uCheck.error });
          return;
        }
        if (await isUsernameTaken(uCheck.lower, userId)) {
          res.status(409).json({ error: 'Username already taken' });
          return;
        }
        userUpdate.username = uCheck.normalized;
        userUpdate.usernameLower = uCheck.lower;
      }
      if (body.phone !== undefined) {
        const rawPhone = String(body.phone || '').trim();
        if (!rawPhone) {
          userUpdate.phone = null;
        } else {
          const phCode = typeof body.countryCode === 'string' && body.countryCode.trim() ? body.countryCode.trim() : '+91';
          const phoneCheck = validateFullPhoneString(rawPhone, phCode);
          if (!phoneCheck.valid) {
            res.status(400).json({ error: phoneCheck.error, field: 'phone' });
            return;
          }
          userUpdate.phone = phoneCheck.e164;
        }
      }
      if (body.avatarUrl === null) {
        userUpdate.avatarUrl = null;
      } else if (typeof body.avatarUrl === 'string' && body.avatarUrl.trim()) {
        const av = body.avatarUrl.trim();
        if (av.startsWith('data:image/') && av.length <= 1_800_000) {
          if (parseImageDataUrl(av)) {
            userUpdate.avatarUrl = av;
          } else {
            res.status(400).json({ error: 'Avatar must be a valid JPEG, PNG, or WebP image.' });
            return;
          }
        } else if (/^https:\/\/[^\s]+$/i.test(av) && av.length <= 500) {
          userUpdate.avatarUrl = av;
        } else {
          res.status(400).json({ error: 'Profile picture must be under ~1.2 MB (JPEG, PNG, or WebP).' });
          return;
        }
      }
      if (Object.keys(userUpdate).length > 0) {
        await db.transaction(async (tx) => {
          if (userUpdate.usernameLower) {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(78123456)`);
            const dup = await tx
              .select({ id: users.id })
              .from(users)
              .where(and(eq(users.usernameLower, userUpdate.usernameLower), ne(users.id, userId)))
              .limit(1);
            if (dup.length > 0) {
              throw new Error('USERNAME_TAKEN');
            }
          }
          await tx.update(users).set(userUpdate).where(eq(users.id, userId));
        });
      }

      const existingProfile = await db
        .select({ id: patientProfiles.id })
        .from(patientProfiles)
        .where(eq(patientProfiles.userId, userId))
        .limit(1);

      if (existingProfile.length === 0) {
        await db.insert(patientProfiles).values({
          userId,
          preferredLanguage: update.preferredLanguage ?? 'en',
          dashboardTemplate: update.dashboardTemplate ?? 'clinical',
          bloodGroup: update.bloodGroup ?? null,
          emergencyContact: update.emergencyContact ?? null,
          allergies: update.allergies ?? null,
          age: update.age ?? null,
        });
      } else {
        await db
          .update(patientProfiles)
          .set(update)
          .where(eq(patientProfiles.userId, userId));
      }

      const fullUser = await fetchFullUser(userId);
      emitSyncEvent('customer_updated', { entityId: userId, patientId: userId, status: 'PROFILE_UPDATED' });
      res.json({ user: fullUser });
    } catch (error) {
      if (error instanceof Error && error.message === 'USERNAME_TAKEN') {
        res.status(409).json({ error: 'Username already taken', field: 'username' });
        return;
      }
      const pgCode = (error as { code?: string; cause?: { code?: string } })?.code ||
        (error as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({
          error: 'An account with this email already exists.',
          code: 'EMAIL_EXISTS',
          field: 'email',
        });
        return;
      }
      console.error('Profile update failed:', error);
      res.status(500).json({ error: 'Unable to update profile.' });
    }
  };
  app.patch('/api/patient/profile', requireAuth, requireRegistered, requireRole('PATIENT'), handleProfileUpdate);
  app.patch('/api/profile', requireAuth, requireRegistered, handleProfileUpdate);

  // Forgot Password: single-use expiring reset token stored hashed in password_reset_tokens
  app.post('/api/auth/forgot-password', async (req, res) => {
    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`forgot:ip:${ip}`, { windowMs: 15 * 60 * 1000, maxRequests: 10 });
    if (!ipLimit.allowed) {
      applyRateLimitHeaders(res, ipLimit.retryAfterSeconds);
      res.status(429).json({
        error: `Too many password reset requests. Please wait ${ipLimit.retryAfterSeconds}s and try again.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: ipLimit.retryAfterSeconds,
      });
      return;
    }

    try {
      const parsedForgot = forgotPasswordBodySchema.safeParse({ email: typeof req.body?.email === 'string' ? req.body.email : '' });
      if (!parsedForgot.success) {
        const parsedErr = extractEmailZodError(parsedForgot.error);
        res.status(400).json({ error: parsedErr.error, code: parsedErr.code, field: 'email' });
        return;
      }
      const normalizedEmail = parsedForgot.data.email;

      const cooldownKey = `forgot_pw:${normalizedEmail}`;
      const waitSec = getCooldownRemainingSeconds(cooldownKey);
      if (waitSec > 0) {
        applyRateLimitHeaders(res, waitSec);
        res.status(429).json({
          error: `Please wait ${waitSec}s before requesting another password reset link.`,
          code: 'COOLDOWN_ACTIVE',
          retryAfterSeconds: waitSec,
        });
        return;
      }
      setCooldown(cooldownKey, 60);

      // Always return the same neutral message regardless of account existence to prevent enumeration
      const neutralMessage =
        'If an account matches that email address, we have sent instructions to reset the password (link valid for 30 minutes).';

      const [userRow] = await withDbRetry(() =>
        db
          .select({ id: users.id, name: users.name, email: users.email, status: users.status })
          .from(users)
          .where(sql`lower(${users.email}) = ${normalizedEmail}`)
          .limit(1),
      );

      if (!userRow || userRow.status === 'SUSPENDED') {
        logAuthEvent('auth.forgot_password_accepted', {
          ip,
          email: maskIdentifierForLog(normalizedEmail),
          matched: false,
        });
        res.json({ sent: true, delivery: 'accepted', retryAfterSeconds: 60, message: neutralMessage });
        return;
      }

      // Invalidate any previous unused tokens for this user
      await withDbRetry(() =>
        db
          .update(passwordResetTokens)
          .set({ usedAt: new Date() })
          .where(and(eq(passwordResetTokens.userId, userRow.id), isNull(passwordResetTokens.usedAt))),
      );

      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await withDbRetry(() =>
        db.insert(passwordResetTokens).values({
          userId: userRow.id,
          tokenHash,
          expiresAt,
        }),
      );

      const resetUrl = `${getAppBaseUrl(req)}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const emailResult = await sendEmailViaResend(
        userRow.email,
        'Reset your MediBridge password',
        `<p>Hello ${escapeHtml(userRow.name)},</p><p>Click the single-use link below to reset your password. It expires in 30 minutes.</p><p><a href="${resetUrl}">Reset Password</a></p><p>If you did not request this, you can safely ignore this email.</p>`,
      );

      logAuthEvent('auth.forgot_password_accepted', {
        ip,
        userId: userRow.id,
        matched: true,
        emailSent: emailResult.ok,
        emailReason: emailResult.reason ?? null,
      });

      if (emailResult.ok || isProduction) {
        res.json({
          sent: true,
          delivery: 'accepted',
          retryAfterSeconds: 60,
          message: neutralMessage,
        });
        return;
      }

      // Non-production preview fallback only when email provider is unconfigured or sandbox-restricted
      res.json({
        sent: true,
        delivery: 'preview',
        reason: emailResult.reason,
        retryAfterSeconds: 60,
        resetPreviewUrl: resetUrl,
        resetTokenPreview: rawToken,
        message: neutralMessage,
      });
    } catch (error) {
      console.error('Forgot password error:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to initiate password reset right now.' });
    }
  });

  // Reset Password using single-use expiring token (atomically revokes token + all old sessions)
  app.post('/api/auth/reset-password', async (req, res) => {
    const ip = getClientIp(req);
    const limit = checkRateLimit(`reset:ip:${ip}`, { windowMs: 15 * 60 * 1000, maxRequests: 15 });
    if (!limit.allowed) {
      applyRateLimitHeaders(res, limit.retryAfterSeconds);
      res.status(429).json({
        error: `Too many password reset attempts. Please wait ${limit.retryAfterSeconds}s and try again.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: limit.retryAfterSeconds,
      });
      return;
    }

    try {
      const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      if (!rawToken || rawToken.length < 16) {
        res.status(400).json({ error: 'Invalid or missing password reset token.', code: 'TOKEN_INVALID' });
        return;
      }
      const pwCheck = validatePasswordPolicy(newPassword);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.error, field: 'newPassword' });
        return;
      }

      const tokenHash = hashToken(rawToken);
      const outcome = await db.transaction(async (tx) => {
        const now = new Date();
        const [tokenRow] = await tx
          .select()
          .from(passwordResetTokens)
          .where(eq(passwordResetTokens.tokenHash, tokenHash))
          .limit(1);

        if (!tokenRow) return { ok: false as const, error: 'Reset link is invalid or has expired.', code: 'TOKEN_INVALID' as const };
        if (tokenRow.usedAt) {
          return { ok: false as const, error: 'This reset link has already been used. Request a new link.', code: 'TOKEN_USED' as const };
        }
        if (tokenRow.expiresAt.getTime() < now.getTime()) {
          return { ok: false as const, error: 'This reset link has expired. Request a new link.', code: 'TOKEN_EXPIRED' as const };
        }

        const [targetUser] = await tx
          .select({ id: users.id, passwordHash: users.passwordHash })
          .from(users)
          .where(eq(users.id, tokenRow.userId))
          .limit(1);

        if (!targetUser) return { ok: false as const, error: 'Reset link is invalid or has expired.', code: 'TOKEN_INVALID' as const };

        const reused = await isPasswordReused(tx, tokenRow.userId, newPassword, targetUser.passwordHash);
        if (reused) {
          return { ok: false as const, error: PASSWORD_REUSED_ERROR, code: 'PASSWORD_REUSED' as const };
        }

        // Atomically claim the token so concurrent requests cannot redeem it twice
        const consumed = await tx
          .update(passwordResetTokens)
          .set({ usedAt: now })
          .where(
            and(
              eq(passwordResetTokens.id, tokenRow.id),
              isNull(passwordResetTokens.usedAt),
              gt(passwordResetTokens.expiresAt, now),
            ),
          )
          .returning({ id: passwordResetTokens.id });

        if (consumed.length === 0) {
          return { ok: false as const, error: 'This reset link has already been used or expired.', code: 'TOKEN_USED' as const };
        }

        // Invalidate any sibling unused reset tokens for this account
        await tx
          .update(passwordResetTokens)
          .set({ usedAt: now })
          .where(and(eq(passwordResetTokens.userId, tokenRow.userId), isNull(passwordResetTokens.usedAt)));

        const nextHash = hashSecret(newPassword);
        await ensureHashInPasswordHistory(tx, tokenRow.userId, targetUser.passwordHash);
        await tx.insert(passwordHistory).values({ userId: tokenRow.userId, passwordHash: nextHash });
        await tx
          .update(users)
          .set({ passwordHash: nextHash })
          .where(eq(users.id, tokenRow.userId));

        // Revoke all previously issued sessions & refresh tokens for this user
        await revokeUserSessions(tx, tokenRow.userId);
        return { ok: true as const, userId: tokenRow.userId };
      });

      if (!outcome.ok) {
        logAuthEvent('auth.reset_password_failed', { ip, code: outcome.code });
        res.status(400).json({ error: outcome.error, code: outcome.code, field: outcome.code === 'PASSWORD_REUSED' ? 'newPassword' : undefined });
        return;
      }

      logAuthEvent('auth.reset_password_success', { ip, userId: outcome.userId });
      res.json({ reset: true, message: 'Password updated successfully. All prior sessions have been signed out — please sign in with your new password.' });
    } catch (error) {
      console.error('Reset password error:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to reset password right now.' });
    }
  });

  // Change Password for authenticated users (revokes old sessions and returns a fresh session pair)
  app.post('/api/auth/change-password', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    try {
      const userId = req.auth!.userId!;
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string'
          ? req.body.confirmPassword
          : typeof req.body?.confirmNewPassword === 'string'
            ? req.body.confirmNewPassword
            : undefined;

      const pwCheck = validatePasswordPolicy(newPassword);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.error, field: 'newPassword' });
        return;
      }
      if (confirmPassword !== undefined && newPassword !== confirmPassword) {
        res.status(400).json({ error: 'New password and confirm password do not match.', field: 'confirmPassword' });
        return;
      }

      const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const hadPassword = Boolean(userRow.passwordHash);
      if (hadPassword && userRow.passwordHash) {
        if (!currentPassword) {
          res.status(400).json({ error: 'Please enter your current password.', field: 'currentPassword' });
          return;
        }
        if (!verifySecret(currentPassword, userRow.passwordHash)) {
          res.status(401).json({ error: 'Current password is incorrect.', field: 'currentPassword' });
          return;
        }
        if (newPassword === currentPassword) {
          res.status(400).json({ error: PASSWORD_REUSED_ERROR, code: 'PASSWORD_REUSED', field: 'newPassword' });
          return;
        }
      }

      const reused = await isPasswordReused(db, userId, newPassword, userRow.passwordHash);
      if (reused) {
        res.status(400).json({ error: PASSWORD_REUSED_ERROR, code: 'PASSWORD_REUSED', field: 'newPassword' });
        return;
      }

      const nextHash = hashSecret(newPassword);
      await db.transaction(async (tx) => {
        await ensureHashInPasswordHistory(tx, userId, userRow.passwordHash);
        await tx.insert(passwordHistory).values({ userId, passwordHash: nextHash });
        await tx
          .update(users)
          .set({ passwordHash: nextHash })
          .where(eq(users.id, userId));
        await revokeUserSessions(tx, userId);
      });

      const sessionRole = userRow.role === 'ADMIN' ? ('ADMIN' as const) : ('PATIENT' as const);
      const token = signSessionToken({
        userId: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        role: sessionRole,
      });
      const refresh = signRefreshToken({
        userId: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        role: sessionRole,
      });

      logAuthEvent('auth.change_password_success', { userId, ip: getClientIp(req) });
      res.json({
        changed: true,
        hasPassword: true,
        token,
        refreshToken: refresh.token,
        message: hadPassword ? 'Password changed successfully.' : 'Password set successfully.',
      });
    } catch (error) {
      console.error('Change password failed:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to change password right now.' });
    }
  });

  // Verify current password before modifying sensitive privacy settings
  app.post('/api/auth/verify-password', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    const ip = getClientIp(req);
    const userId = req.auth!.userId!;
    const failKey = `verify_pw:${userId}:${ip}`;
    const limit = checkRateLimit(failKey, { windowMs: 10 * 60 * 1000, maxRequests: 15 });
    if (!limit.allowed) {
      applyRateLimitHeaders(res, limit.retryAfterSeconds);
      res.status(429).json({
        error: `Too many verification attempts. Please wait ${limit.retryAfterSeconds}s.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    try {
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      if (!currentPassword) {
        res.status(400).json({ error: 'Please enter your current password.', field: 'currentPassword' });
        return;
      }

      const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (!userRow.passwordHash) {
        res.status(400).json({
          error: 'No password is set on this account yet. Set a password first or re-authenticate with Google.',
          code: 'NO_LOCAL_PASSWORD',
        });
        return;
      }
      if (!verifySecret(currentPassword, userRow.passwordHash)) {
        recordAuthFailure(failKey, { freeAttempts: 5, baseLockMs: 60_000, maxLockMs: 15 * 60 * 1000 });
        res.status(401).json({ error: 'Current password is incorrect.', field: 'currentPassword' });
        return;
      }
      clearAuthFailures(failKey);
      res.json({ verified: true });
    } catch (error) {
      console.error('Password verification failed:', error instanceof Error ? error.message : error);
      res.status(500).json({ error: 'Unable to verify password right now.' });
    }
  });

  // ==================== PATIENT: REMINDERS & DOSE TIMELINE ====================

  app.get('/api/reminders', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const dateParam = isValidDateISO(req.query['date']) ? req.query['date'] : formatLocalDateISO();

      const reminderRows = await db
        .select()
        .from(reminders)
        .where(and(eq(reminders.patientId, patientId), eq(reminders.active, true)))
        .orderBy(desc(reminders.createdAt));

      const logRows = await db
        .select({
          id: doseLogs.id,
          reminderId: doseLogs.reminderId,
          medicineName: reminders.medicineName,
          scheduledDate: doseLogs.scheduledDate,
          scheduledTime: doseLogs.scheduledTime,
          status: doseLogs.status,
          snoozedUntil: doseLogs.snoozedUntil,
          loggedAt: doseLogs.loggedAt,
        })
        .from(doseLogs)
        .innerJoin(reminders, eq(doseLogs.reminderId, reminders.id))
        .where(and(eq(doseLogs.patientId, patientId), eq(doseLogs.scheduledDate, dateParam)))
        .orderBy(desc(doseLogs.loggedAt));

      const recentStockLogs = await db
        .select({
          id: stockLogs.id,
          reminderId: stockLogs.reminderId,
          medicineName: reminders.medicineName,
          delta: stockLogs.delta,
          previousStock: stockLogs.previousStock,
          newStock: stockLogs.newStock,
          reason: stockLogs.reason,
          createdAt: stockLogs.createdAt,
        })
        .from(stockLogs)
        .innerJoin(reminders, eq(stockLogs.reminderId, reminders.id))
        .where(eq(stockLogs.patientId, patientId))
        .orderBy(desc(stockLogs.createdAt))
        .limit(20);

      res.json({
        reminders: reminderRows,
        doseLogs: logRows,
        stockLogs: recentStockLogs,
        date: dateParam,
      });
    } catch (error) {
      console.error('Failed to fetch reminders:', error);
      res.status(500).json({ error: 'Unable to load reminders.' });
    }
  });

  app.post('/api/reminders', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const body = req.body ?? {};
      const medicineName = typeof body.medicineName === 'string' ? body.medicineName.trim() : '';
      const dosage = typeof body.dosage === 'string' ? body.dosage.trim() : '';
      const dosageForm = typeof body.dosageForm === 'string' ? body.dosageForm.trim() : 'Tablet';
      const frequency = ['ONCE', 'TWICE', 'THRICE', 'CUSTOM'].includes(body.frequency) ? body.frequency : 'ONCE';
      const mealRelation = ['BEFORE_FOOD', 'AFTER_FOOD', 'WITH_FOOD', 'ANYTIME'].includes(body.mealRelation)
        ? body.mealRelation
        : 'AFTER_FOOD';
      const scheduledTimes = Array.isArray(body.scheduledTimes)
        ? body.scheduledTimes.filter(isValidTimeHHMM)
        : ['08:00'];
      const startDate = isValidDateISO(body.startDate) ? body.startDate : formatLocalDateISO();
      const endDate = isValidDateISO(body.endDate) ? body.endDate : null;
      const expiryDate = isValidDateISO(body.expiryDate) ? body.expiryDate : null;
      const maxDailyDosage =
        typeof body.maxDailyDosage === 'string' && body.maxDailyDosage.trim()
          ? body.maxDailyDosage.trim().slice(0, 120)
          : null;
      const rawMaxDoses = Number(body.maxDailyDoses);
      const maxDailyDoses =
        body.maxDailyDoses !== undefined && body.maxDailyDoses !== '' && body.maxDailyDoses !== null && Number.isFinite(rawMaxDoses)
          ? Math.max(1, Math.min(50, Math.floor(rawMaxDoses)))
          : null;
      const rawDoseCount = Number(body.doseCount);
      const doseCount = Number.isFinite(rawDoseCount) ? Math.max(1, Math.min(20, Math.floor(rawDoseCount) || 1)) : 1;
      const rawTotalQty = Number(body.totalQuantity);
      const totalQuantity = Number.isFinite(rawTotalQty) ? Math.max(1, Math.min(1000, Math.floor(rawTotalQty) || 30)) : 30;
      const rawCurrentStock = Number(body.currentStock);
      const currentStock =
        body.currentStock !== undefined && body.currentStock !== null && body.currentStock !== '' && Number.isFinite(rawCurrentStock)
          ? Math.max(0, Math.min(1000, Math.floor(rawCurrentStock)))
          : totalQuantity;
      const rawThreshold = Number(body.lowStockThreshold);
      const lowStockThreshold =
        body.lowStockThreshold !== undefined && body.lowStockThreshold !== null && body.lowStockThreshold !== '' && Number.isFinite(rawThreshold)
          ? Math.max(0, Math.min(200, Math.floor(rawThreshold)))
          : 5;
      const medicineId = body.medicineId ? Number(body.medicineId) : null;
      const prescriptionId = body.prescriptionId ? Number(body.prescriptionId) : null;
      let isRxRequired = Boolean(body.isRxRequired);
      let imageUrl: string | null = isAllowedMedicineImageUrl(body.imageUrl)
        ? resolveMedicineImage(body.imageUrl, dosageForm)
        : getLocalMedicineImageForForm(dosageForm);

      if (!medicineName || !dosage) {
        res.status(400).json({ error: 'Medicine name and dosage are required.' });
        return;
      }
      if (scheduledTimes.length === 0) {
        res.status(400).json({ error: 'Add at least one valid reminder time (HH:MM).' });
        return;
      }

      if (medicineId) {
        const [med] = await db.select().from(medicines).where(eq(medicines.id, medicineId)).limit(1);
        if (med) {
          isRxRequired = med.isRxRequired;
          if (!body.imageUrl && med.imageUrl) {
            imageUrl = resolveMedicineImage(med.imageUrl, med.dosageForm);
          }
        }
      }

      // Prescription attachment is optional for scheduling OTC and Rx medicines
      let linkedRxId: number | null = null;
      if (prescriptionId && Number.isInteger(prescriptionId)) {
        const [ownedRx] = await withDbRetry(() =>
          db
            .select({ id: prescriptions.id })
            .from(prescriptions)
            .where(and(eq(prescriptions.id, prescriptionId), eq(prescriptions.patientId, patientId)))
            .limit(1),
        );
        if (ownedRx) linkedRxId = ownedRx.id;
      }

      const [inserted] = await db
        .insert(reminders)
        .values({
          patientId,
          medicineId,
          prescriptionId: linkedRxId,
          medicineName,
          dosage,
          dosageForm,
          doseCount,
          frequency,
          scheduledTimes,
          mealRelation,
          startDate,
          endDate,
          expiryDate,
          maxDailyDosage,
          maxDailyDoses,
          totalQuantity,
          currentStock,
          lowStockThreshold,
          imageUrl,
          isRxRequired,
          active: true,
        })
        .returning();

      await db.insert(stockLogs).values({
        reminderId: inserted.id,
        patientId,
        delta: currentStock,
        previousStock: 0,
        newStock: currentStock,
        reason: 'INITIAL_STOCK',
      });

      emitSyncEvent('customer_updated', { entityId: inserted.id, patientId, status: 'REMINDER_CREATED' });
      res.status(201).json({ reminder: inserted });
    } catch (error) {
      console.error('Failed to create reminder:', error);
      res.status(500).json({ error: 'Unable to save medication reminder.' });
    }
  });

  app.patch('/api/reminders/:id', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const reminderId = Number(req.params['id']);
      if (!Number.isInteger(reminderId) || reminderId <= 0) {
        res.status(400).json({ error: 'Invalid reminder ID.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(reminders)
        .where(and(eq(reminders.id, reminderId), eq(reminders.patientId, patientId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Reminder not found.' });
        return;
      }

      const body = req.body ?? {};
      const updates: Partial<typeof reminders.$inferInsert> = {};

      if (typeof body.medicineName === 'string' && body.medicineName.trim()) {
        updates.medicineName = body.medicineName.trim().slice(0, 140);
      }
      if (typeof body.dosage === 'string' && body.dosage.trim()) {
        updates.dosage = body.dosage.trim().slice(0, 60);
      }
      if (typeof body.dosageForm === 'string' && body.dosageForm.trim()) {
        updates.dosageForm = body.dosageForm.trim().slice(0, 40);
      }
      if (body.doseCount !== undefined) {
        updates.doseCount = Math.max(1, Math.min(20, Math.floor(Number(body.doseCount) || 1)));
      }
      if (['ONCE', 'TWICE', 'THRICE', 'CUSTOM'].includes(body.frequency)) {
        updates.frequency = body.frequency;
      }
      if (Array.isArray(body.scheduledTimes)) {
        const validTimes = body.scheduledTimes.filter(isValidTimeHHMM);
        if (validTimes.length === 0) {
          res.status(400).json({ error: 'Provide at least one valid reminder time (HH:MM).' });
          return;
        }
        updates.scheduledTimes = validTimes;
      }
      if (['BEFORE_FOOD', 'AFTER_FOOD', 'WITH_FOOD', 'ANYTIME'].includes(body.mealRelation)) {
        updates.mealRelation = body.mealRelation;
      }
      if (isValidDateISO(body.startDate)) {
        updates.startDate = body.startDate;
      }
      if (body.endDate === null || body.endDate === '') {
        updates.endDate = null;
      } else if (isValidDateISO(body.endDate)) {
        updates.endDate = body.endDate;
      }
      if (body.expiryDate === null || body.expiryDate === '') {
        updates.expiryDate = null;
      } else if (isValidDateISO(body.expiryDate)) {
        updates.expiryDate = body.expiryDate;
      }
      if (body.maxDailyDosage !== undefined) {
        updates.maxDailyDosage =
          typeof body.maxDailyDosage === 'string' && body.maxDailyDosage.trim()
            ? body.maxDailyDosage.trim().slice(0, 120)
            : null;
      }
      if (body.maxDailyDoses !== undefined) {
        if (body.maxDailyDoses === null || body.maxDailyDoses === '') {
          updates.maxDailyDoses = null;
        } else {
          const parsedMax = Number(body.maxDailyDoses);
          if (Number.isFinite(parsedMax)) {
            updates.maxDailyDoses = Math.max(1, Math.min(50, Math.floor(parsedMax)));
          }
        }
      }
      if (body.totalQuantity !== undefined) {
        updates.totalQuantity = Math.max(1, Math.min(1000, Math.floor(Number(body.totalQuantity) || 1)));
      }
      if (isAllowedMedicineImageUrl(body.imageUrl)) {
        updates.imageUrl = resolveMedicineImage(body.imageUrl, updates.dosageForm ?? existing.dosageForm);
      }
      if (body.lowStockThreshold !== undefined && Number.isFinite(Number(body.lowStockThreshold))) {
        updates.lowStockThreshold = Math.max(0, Math.min(200, Math.floor(Number(body.lowStockThreshold))));
      }
      if (body.active !== undefined) {
        updates.active = Boolean(body.active);
      }

      let stockDelta = 0;
      if (body.addStock !== undefined) {
        const added = Math.max(1, Math.min(500, Math.floor(Number(body.addStock))));
        stockDelta = added;
        updates.currentStock = existing.currentStock + added;
        updates.totalQuantity = Math.max(updates.totalQuantity ?? existing.totalQuantity, existing.currentStock + added);
      } else if (body.currentStock !== undefined) {
        const nextStock = Math.max(0, Math.min(1000, Math.floor(Number(body.currentStock))));
        stockDelta = nextStock - existing.currentStock;
        updates.currentStock = nextStock;
      }

      if (Object.keys(updates).length === 0) {
        res.json({ reminder: existing });
        return;
      }

      const [updated] = await db
        .update(reminders)
        .set(updates)
        .where(eq(reminders.id, reminderId))
        .returning();

      if (stockDelta !== 0) {
        await db.insert(stockLogs).values({
          reminderId,
          patientId,
          delta: stockDelta,
          previousStock: existing.currentStock,
          newStock: updated.currentStock,
          reason: 'MANUAL_RESTOCK',
        });
      }

      emitSyncEvent('customer_updated', { entityId: reminderId, patientId, status: 'REMINDER_UPDATED' });
      res.json({ reminder: updated });
    } catch (error) {
      console.error('Failed to update reminder:', error);
      res.status(500).json({ error: 'Unable to update reminder.' });
    }
  });

  app.delete('/api/reminders/:id', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const reminderId = Number(req.params['id']);
      if (!Number.isInteger(reminderId) || reminderId <= 0) {
        res.status(400).json({ error: 'Invalid reminder ID.' });
        return;
      }

      const [deleted] = await db
        .delete(reminders)
        .where(and(eq(reminders.id, reminderId), eq(reminders.patientId, patientId)))
        .returning({ id: reminders.id });

      if (!deleted) {
        res.status(404).json({ error: 'Reminder not found.' });
        return;
      }

      emitSyncEvent('customer_updated', { entityId: reminderId, patientId, status: 'REMINDER_DELETED' });
      res.json({ deleted: true });
    } catch (error) {
      console.error('Failed to delete reminder:', error);
      res.status(500).json({ error: 'Unable to delete reminder.' });
    }
  });

  // Log dose action (TAKEN / SKIPPED / SNOOZED) with automatic stock decrement
  app.post('/api/reminders/:id/dose', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const reminderId = Number(req.params['id']);
      const status = req.body?.status;
      const scheduledDate = isValidDateISO(req.body?.scheduledDate)
        ? req.body.scheduledDate
        : formatLocalDateISO();
      const scheduledTime = isValidTimeHHMM(req.body?.scheduledTime) ? req.body.scheduledTime : '08:00';

      if (!['TAKEN', 'SKIPPED', 'SNOOZED'].includes(status)) {
        res.status(400).json({ error: 'Status must be TAKEN, SKIPPED, or SNOOZED.' });
        return;
      }

      const [reminder] = await db
        .select()
        .from(reminders)
        .where(and(eq(reminders.id, reminderId), eq(reminders.patientId, patientId)))
        .limit(1);

      if (!reminder) {
        res.status(404).json({ error: 'Reminder not found.' });
        return;
      }

      const [prevLog] = await db
        .select()
        .from(doseLogs)
        .where(
          and(
            eq(doseLogs.reminderId, reminderId),
            eq(doseLogs.scheduledDate, scheduledDate),
            eq(doseLogs.scheduledTime, scheduledTime),
          ),
        )
        .orderBy(desc(doseLogs.loggedAt))
        .limit(1);

      const rawSnooze = Number(req.body?.snoozeMinutes);
      const snoozeMinutes =
        Number.isFinite(rawSnooze) && rawSnooze >= 1 && rawSnooze <= 120
          ? Math.floor(rawSnooze)
          : 15;

      const rawTriggerAt = Number(req.body?.snoozeTriggerAt);
      const targetMs =
        Number.isFinite(rawTriggerAt) && rawTriggerAt > Date.now()
          ? rawTriggerAt
          : Date.now() + snoozeMinutes * 60 * 1000;

      const snoozedUntil = status === 'SNOOZED' ? formatLocalTime12h(new Date(targetMs)) : null;

      let logRow;
      if (prevLog) {
        const [updatedLog] = await db
          .update(doseLogs)
          .set({ status, snoozedUntil, loggedAt: new Date() })
          .where(eq(doseLogs.id, prevLog.id))
          .returning();
        logRow = updatedLog;
      } else {
        const [insertedLog] = await db
          .insert(doseLogs)
          .values({
            reminderId,
            patientId,
            scheduledDate,
            scheduledTime,
            status,
            snoozedUntil,
          })
          .returning();
        logRow = insertedLog;
      }

      let updatedReminder = reminder;

      // Auto-decrement stock when newly marked TAKEN; restore if toggled off TAKEN
      const wasTaken = prevLog?.status === 'TAKEN';
      const nowTaken = status === 'TAKEN';

      if (!wasTaken && nowTaken) {
        const nextStock = Math.max(0, reminder.currentStock - reminder.doseCount);
        const delta = nextStock - reminder.currentStock;
        const [remRow] = await db
          .update(reminders)
          .set({ currentStock: nextStock })
          .where(eq(reminders.id, reminderId))
          .returning();
        updatedReminder = remRow;

        await db.insert(stockLogs).values({
          reminderId,
          patientId,
          delta,
          previousStock: reminder.currentStock,
          newStock: nextStock,
          reason: 'DOSE_TAKEN',
        });
      } else if (wasTaken && !nowTaken) {
        const nextStock = reminder.currentStock + reminder.doseCount;
        const [remRow] = await db
          .update(reminders)
          .set({ currentStock: nextStock })
          .where(eq(reminders.id, reminderId))
          .returning();
        updatedReminder = remRow;

        await db.insert(stockLogs).values({
          reminderId,
          patientId,
          delta: reminder.doseCount,
          previousStock: reminder.currentStock,
          newStock: nextStock,
          reason: 'MANUAL_RESTOCK',
        });
      }

      emitSyncEvent('customer_updated', { entityId: reminderId, patientId, status: `DOSE_${status}` });
      res.json({
        doseLog: { ...logRow, medicineName: reminder.medicineName },
        reminder: updatedReminder,
        lowStockAlert: updatedReminder.currentStock <= updatedReminder.lowStockThreshold,
      });
    } catch (error) {
      console.error('Failed to log dose:', error);
      res.status(500).json({ error: 'Unable to update dose status.' });
    }
  });

  // Persistent adherence history with medicine names and computed summary metrics
  app.get('/api/adherence/history', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const rows = await withDbRetry(() =>
        db
          .select({
            id: doseLogs.id,
            reminderId: doseLogs.reminderId,
            medicineName: reminders.medicineName,
            scheduledDate: doseLogs.scheduledDate,
            scheduledTime: doseLogs.scheduledTime,
            status: doseLogs.status,
            snoozedUntil: doseLogs.snoozedUntil,
            loggedAt: doseLogs.loggedAt,
          })
          .from(doseLogs)
          .innerJoin(reminders, eq(doseLogs.reminderId, reminders.id))
          .where(eq(doseLogs.patientId, patientId))
          .orderBy(desc(doseLogs.loggedAt))
          .limit(200),
      );

      let taken = 0;
      let skipped = 0;
      let snoozed = 0;
      for (const r of rows) {
        if (r.status === 'TAKEN') taken += 1;
        else if (r.status === 'SKIPPED') skipped += 1;
        else if (r.status === 'SNOOZED') snoozed += 1;
      }
      const total = taken + skipped + snoozed;
      const adherenceRate = total > 0 ? Math.round((taken / total) * 100) : 0;

      res.json({
        logs: rows,
        summary: { total, taken, skipped, snoozed, adherenceRate },
      });
    } catch (error) {
      console.error('Failed to fetch adherence history:', error);
      res.status(500).json({ error: 'Unable to load adherence history.' });
    }
  });

  // ==================== HEALTH RECORDS (CAMERA + FILE UPLOADS) ====================

  app.get('/api/health-records', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const userId = req.auth!.userId!;
      const rows = await withDbRetry(() =>
        db
          .select()
          .from(healthRecords)
          .where(eq(healthRecords.userId, userId))
          .orderBy(desc(healthRecords.createdAt)),
      );
      res.json({ records: rows });
    } catch (error) {
      console.error('Failed to fetch health records:', error);
      res.status(500).json({ error: 'Unable to load health records.' });
    }
  });

  app.get('/api/health-records/:id/file', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid record ID.' });
        return;
      }
      const [record] = await withDbRetry(() =>
        db.select().from(healthRecords).where(eq(healthRecords.id, id)).limit(1),
      );
      if (!record) {
        res.status(404).json({ error: 'Health record not found.' });
        return;
      }
      if (req.auth!.role !== 'ADMIN' && record.userId !== req.auth!.userId) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const ext = MIME_TO_EXT[record.fileMimeType] || 'bin';
      const diskPath = path.resolve(HEALTH_RECORDS_UPLOAD_DIR, `hr-${record.id}.${ext}`);
      res.setHeader('Content-Type', record.fileMimeType);
      res.setHeader('Content-Disposition', `inline; filename="${record.fileName.replace(/["\r\n]/g, '')}"`);
      if (diskPath.startsWith(HEALTH_RECORDS_UPLOAD_DIR + path.sep) && fs.existsSync(diskPath)) {
        res.sendFile(diskPath);
        return;
      }
      const commaIdx = record.fileDataUrl.indexOf(',');
      if (commaIdx !== -1) {
        res.send(Buffer.from(record.fileDataUrl.slice(commaIdx + 1), 'base64'));
        return;
      }
      res.status(404).json({ error: 'Record file missing.' });
    } catch (error) {
      console.error('Failed to serve health record file:', error);
      res.status(500).json({ error: 'Unable to load health record file.' });
    }
  });

  app.post('/api/health-records', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const userId = req.auth!.userId!;
      const body = req.body ?? {};
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '';
      const category = typeof body.category === 'string' && body.category.trim()
        ? body.category.trim().slice(0, 60)
        : 'Report';
      const recordDate = isValidDateISO(body.recordDate) ? body.recordDate : formatLocalDateISO();
      const doctorOrLab = typeof body.doctorOrLab === 'string' && body.doctorOrLab.trim()
        ? body.doctorOrLab.trim().slice(0, 120)
        : null;
      const notes = typeof body.notes === 'string' && body.notes.trim()
        ? body.notes.trim().slice(0, 1000)
        : null;
      const source = body.source === 'camera' ? 'camera' : 'upload';
      const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 140) : '';
      const fileMimeType = typeof body.fileMimeType === 'string' ? body.fileMimeType.trim().toLowerCase() : '';
      const fileDataUrl = typeof body.fileDataUrl === 'string' ? body.fileDataUrl : '';

      if (!title) {
        res.status(400).json({ error: 'Record title is required.', field: 'title' });
        return;
      }
      if (!fileName || !ALLOWED_HEALTH_RECORD_MIMES.has(fileMimeType)) {
        res.status(400).json({ error: 'Only PDF, JPG, PNG, or WEBP files are allowed.' });
        return;
      }
      const dataPrefix = `data:${fileMimeType};base64,`;
      if (!fileDataUrl.startsWith(dataPrefix)) {
        res.status(400).json({ error: 'Invalid file payload.' });
        return;
      }
      const base64Body = fileDataUrl.slice(dataPrefix.length).replace(/\s+/g, '');
      const decodedSize = Buffer.byteLength(base64Body, 'base64');
      const fileSize = decodedSize;
      if (fileSize <= 0 || fileSize > MAX_HEALTH_RECORD_BYTES) {
        res.status(400).json({ error: 'File must be under 4 MB.' });
        return;
      }

      const [inserted] = await db
        .insert(healthRecords)
        .values({
          userId,
          title,
          category,
          recordDate,
          doctorOrLab,
          notes,
          fileName,
          fileMimeType,
          fileSize,
          fileDataUrl,
          source,
        })
        .returning();

      const savedRef = saveHealthRecordToDisk(inserted.id, fileMimeType, fileDataUrl);
      let finalRecord = inserted;
      if (savedRef) {
        const [withRef] = await db
          .update(healthRecords)
          .set({ storageRef: savedRef })
          .where(eq(healthRecords.id, inserted.id))
          .returning();
        if (withRef) finalRecord = withRef;
      }

      res.status(201).json({ record: finalRecord });
    } catch (error) {
      console.error('Failed to save health record:', error);
      res.status(500).json({ error: 'Unable to save health record.' });
    }
  });

  app.delete('/api/health-records/:id', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const userId = req.auth!.userId!;
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid record ID.' });
        return;
      }
      const [existing] = await db
        .select({ id: healthRecords.id })
        .from(healthRecords)
        .where(and(eq(healthRecords.id, id), eq(healthRecords.userId, userId)))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Health record not found.' });
        return;
      }
      await db.delete(healthRecords).where(and(eq(healthRecords.id, id), eq(healthRecords.userId, userId)));
      removeHealthRecordFromDisk(id);
      res.json({ deleted: true, id });
    } catch (error) {
      console.error('Failed to delete health record:', error);
      res.status(500).json({ error: 'Unable to delete health record.' });
    }
  });

  // ==================== PRESCRIPTIONS ====================

  app.get('/api/prescriptions', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const rows = await withDbRetry(() =>
        db
          .select({
            id: prescriptions.id,
            patientId: prescriptions.patientId,
            doctorId: prescriptions.doctorId,
            medicineId: prescriptions.medicineId,
            medicineNameSnapshot: prescriptions.medicineNameSnapshot,
            fileName: prescriptions.fileName,
            fileMimeType: prescriptions.fileMimeType,
            fileSize: prescriptions.fileSize,
            fileDataUrl: prescriptions.fileDataUrl,
            fileUrl: prescriptions.fileUrl,
            ocrText: prescriptions.ocrText,
            status: prescriptions.status,
            doctorNotes: prescriptions.doctorNotes,
            issuedSummary: prescriptions.issuedSummary,
            reviewedAt: prescriptions.reviewedAt,
            createdAt: prescriptions.createdAt,
            doctorName: users.name,
          })
          .from(prescriptions)
          .leftJoin(users, eq(prescriptions.doctorId, users.id))
          .where(eq(prescriptions.patientId, patientId))
          .orderBy(desc(prescriptions.createdAt)),
      );

      res.json({ prescriptions: rows });
    } catch (error) {
      console.error('Failed to fetch prescriptions:', error);
      res.status(500).json({ error: 'Unable to load prescriptions.' });
    }
  });

  // Serve persisted prescription file (owner or ADMIN only)
  app.get('/api/prescriptions/:id/file', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid prescription ID.' });
        return;
      }
      const [rx] = await withDbRetry(() =>
        db.select().from(prescriptions).where(eq(prescriptions.id, id)).limit(1),
      );
      if (!rx) {
        res.status(404).json({ error: 'Prescription not found.' });
        return;
      }
      if (req.auth!.role !== 'ADMIN' && rx.patientId !== req.auth!.userId) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const ext = MIME_TO_EXT[rx.fileMimeType] || 'bin';
      const diskPath = path.join(RX_UPLOAD_DIR, `rx-${rx.id}.${ext}`);
      res.setHeader('Content-Type', rx.fileMimeType);
      res.setHeader('Content-Disposition', `inline; filename="${rx.fileName.replace(/["\r\n]/g, '')}"`);
      if (fs.existsSync(diskPath)) {
        res.sendFile(diskPath);
        return;
      }
      const commaIdx = rx.fileDataUrl.indexOf(',');
      if (commaIdx !== -1) {
        res.send(Buffer.from(rx.fileDataUrl.slice(commaIdx + 1), 'base64'));
        return;
      }
      res.status(404).json({ error: 'Prescription file content missing.' });
    } catch (error) {
      console.error('Failed to serve prescription file:', error);
      res.status(500).json({ error: 'Unable to load prescription file.' });
    }
  });

  app.post('/api/prescriptions', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const body = req.body ?? {};
      const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 140) : '';
      const fileMimeType = typeof body.fileMimeType === 'string' ? body.fileMimeType.trim() : '';
      const fileDataUrl = typeof body.fileDataUrl === 'string' ? body.fileDataUrl : '';
      const fileSize = Number(body.fileSize) || 0;
      const medicineId = body.medicineId ? Number(body.medicineId) : null;
      const customTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
      const medicineNameSnapshot =
        typeof body.medicineNameSnapshot === 'string' && body.medicineNameSnapshot.trim()
          ? body.medicineNameSnapshot.trim().slice(0, 120)
          : customTitle || null;
      const doctorNameInput = typeof body.doctorName === 'string' ? body.doctorName.trim().slice(0, 120) : '';
      const rxDateInput = isValidDateISO(body.prescriptionDate) ? body.prescriptionDate : '';
      const notesInput = typeof body.notes === 'string' ? body.notes.trim().slice(0, 600) : '';
      const doctorId = body.doctorId ? Number(body.doctorId) : null;

      const hasFile = Boolean(fileDataUrl && fileName);
      if (hasFile) {
        if (!ALLOWED_RX_MIMES.has(fileMimeType)) {
          res.status(400).json({ error: 'Only PDF, JPG, or PNG prescription files are allowed.' });
          return;
        }
        if (fileSize <= 0 || fileSize > MAX_RX_FILE_BYTES) {
          res.status(400).json({ error: 'Prescription file must be under 2 MB.' });
          return;
        }
        if (!fileDataUrl.startsWith(`data:${fileMimeType};base64,`)) {
          res.status(400).json({ error: 'Invalid prescription file payload.' });
          return;
        }
      } else if (!medicineNameSnapshot) {
        res.status(400).json({ error: 'Provide a prescription title/medicine name or upload a prescription file.' });
        return;
      }

      const [profile] = await withDbRetry(() =>
        db
          .select({ assignedDoctorId: patientProfiles.assignedDoctorId })
          .from(patientProfiles)
          .where(eq(patientProfiles.userId, patientId))
          .limit(1),
      );

      const resolvedDoctorId = doctorId ?? profile?.assignedDoctorId ?? null;

      // Run OCR/document authenticity check when a file is attached; manual entries stay PENDING for verification
      const verification = hasFile
        ? await verifyPrescriptionDocument(fileMimeType, fileDataUrl, medicineNameSnapshot)
        : {
            status: 'PENDING' as const,
            issuedSummary: [
              customTitle || medicineNameSnapshot,
              doctorNameInput ? `Doctor: ${doctorNameInput}` : null,
              rxDateInput ? `Date: ${rxDateInput}` : null,
            ]
              .filter(Boolean)
              .join(' · ') || 'Manual prescription entry',
            doctorNotes: notesInput || 'Upload a signed prescription image to complete verification and unlock pharmacy orders.',
            reviewedAt: null,
          };

      const combinedNotes = [
        doctorNameInput ? `Doctor: ${doctorNameInput}` : null,
        rxDateInput ? `Rx Date: ${rxDateInput}` : null,
        notesInput || null,
        verification.doctorNotes || null,
      ]
        .filter(Boolean)
        .join(' | ')
        .slice(0, 1000) || null;

      const ocrText = [verification.issuedSummary, combinedNotes].filter(Boolean).join(' — ').slice(0, 1000) || null;

      const [inserted] = await db
        .insert(prescriptions)
        .values({
          patientId,
          doctorId: resolvedDoctorId,
          medicineId,
          medicineNameSnapshot,
          fileName: hasFile ? fileName : `${(medicineNameSnapshot || 'prescription').replace(/[^a-zA-Z0-9._-]/g, '_')}.txt`,
          fileMimeType: hasFile ? fileMimeType : 'text/plain',
          fileSize: hasFile ? fileSize : Math.max(1, (combinedNotes || '').length),
          fileDataUrl: hasFile ? fileDataUrl : `data:text/plain;base64,${Buffer.from(combinedNotes || medicineNameSnapshot || 'Prescription').toString('base64')}`,
          ocrText,
          status: verification.status,
          issuedSummary: verification.issuedSummary,
          doctorNotes: combinedNotes,
          reviewedAt: verification.reviewedAt,
        })
        .returning();

      const savedUrl = savePrescriptionToDisk(inserted.id, fileMimeType, fileDataUrl);
      let finalRx = inserted;
      if (savedUrl) {
        const [withUrl] = await db
          .update(prescriptions)
          .set({ fileUrl: savedUrl })
          .where(eq(prescriptions.id, inserted.id))
          .returning();
        if (withUrl) finalRx = withUrl;
      }

      emitSyncEvent('prescription_updated', { entityId: finalRx.id, patientId, status: finalRx.status });
      res.status(201).json({ prescription: finalRx });
    } catch (error) {
      console.error('Failed to upload prescription:', error);
      res.status(500).json({ error: 'Unable to upload prescription.' });
    }
  });

  // Re-run fast server-side verification on an existing owned prescription
  app.post('/api/prescriptions/:id/verify', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid prescription ID.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(prescriptions)
        .where(and(eq(prescriptions.id, id), eq(prescriptions.patientId, patientId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Prescription not found.' });
        return;
      }

      if (existing.status === 'APPROVED') {
        res.json({ prescription: existing });
        return;
      }

      const verification = await verifyPrescriptionDocument(
        existing.fileMimeType,
        existing.fileDataUrl,
        existing.medicineNameSnapshot,
      );

      const [updated] = await db
        .update(prescriptions)
        .set({
          status: verification.status,
          issuedSummary: verification.issuedSummary,
          doctorNotes: verification.doctorNotes,
          ocrText: [verification.issuedSummary, verification.doctorNotes].filter(Boolean).join(' — ').slice(0, 1000) || null,
          reviewedAt: verification.reviewedAt,
        })
        .where(and(eq(prescriptions.id, id), eq(prescriptions.patientId, patientId)))
        .returning();

      emitSyncEvent('prescription_updated', { entityId: updated.id, patientId, status: updated.status });
      res.json({ prescription: updated });
    } catch (error) {
      console.error('Failed to verify prescription:', error);
      res.status(500).json({ error: 'Unable to verify prescription right now.' });
    }
  });

  app.delete('/api/prescriptions/:id', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid prescription ID.' });
        return;
      }
      const existing = await db
        .select({ id: prescriptions.id })
        .from(prescriptions)
        .where(and(eq(prescriptions.id, id), eq(prescriptions.patientId, patientId)))
        .limit(1);
      if (existing.length === 0) {
        res.status(404).json({ error: 'Prescription not found.' });
        return;
      }
      await db
        .update(reminders)
        .set({ prescriptionId: null })
        .where(and(eq(reminders.prescriptionId, id), eq(reminders.patientId, patientId)));
      await db
        .delete(prescriptions)
        .where(and(eq(prescriptions.id, id), eq(prescriptions.patientId, patientId)));
      removePrescriptionFromDisk(id);
      emitSyncEvent('prescription_updated', { entityId: id, patientId, status: 'DELETED' });
      res.json({ deleted: true, id });
    } catch (error) {
      console.error('Failed to delete prescription:', error);
      res.status(500).json({ error: 'Unable to delete prescription.' });
    }
  });

  // ==================== ORDER REDIRECT LOGS ====================

  // Patient orders list computed directly from PostgreSQL (live Admin status sync)
  app.get('/api/orders', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const rows = await withDbRetry(() =>
        db
          .select()
          .from(orders)
          .where(eq(orders.patientId, patientId))
          .orderBy(desc(orders.createdAt))
          .limit(100),
      );
      res.json({ orders: rows });
    } catch (error) {
      console.error('Failed to load patient orders:', error);
      res.status(500).json({ error: 'Unable to load orders.' });
    }
  });

  app.get('/api/order-logs', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const [rows, orderRows] = await Promise.all([
        withDbRetry(() =>
          db
            .select()
            .from(orderRedirectLogs)
            .where(eq(orderRedirectLogs.patientId, patientId))
            .orderBy(desc(orderRedirectLogs.clickedAt))
            .limit(50),
        ),
        withDbRetry(() =>
          db
            .select()
            .from(orders)
            .where(eq(orders.patientId, patientId))
            .orderBy(desc(orders.createdAt))
            .limit(100),
        ),
      ]);

      // Attach live PostgreSQL order status from Admin-managed orders table
      const usedOrderIds = new Set<number>();
      const enriched = rows.map((log) => {
        const logTime = new Date(log.clickedAt).getTime();
        const match = orderRows.find((o) => {
          if (usedOrderIds.has(o.id)) return false;
          if (o.pharmacyPartner !== log.pharmacyPartner) return false;
          const sameMed =
            (log.medicineId && o.medicineId === log.medicineId) ||
            o.medicineName.toLowerCase() === log.medicineName.toLowerCase();
          if (!sameMed) return false;
          return Math.abs(new Date(o.createdAt).getTime() - logTime) <= 120_000;
        });
        if (match) usedOrderIds.add(match.id);
        return {
          ...log,
          orderCode: match?.orderCode ?? null,
          orderStatus: match?.status ?? null,
          orderNotes: match?.notes ?? null,
          unitPrice: match?.unitPrice ?? null,
          totalAmount: match?.totalAmount ?? null,
        };
      });

      res.json({ logs: enriched, orders: orderRows });
    } catch (error) {
      console.error('Failed to load order logs:', error);
      res.status(500).json({ error: 'Unable to load order history.' });
    }
  });

  // Order eligibility check — prescription photo is optional and NEVER blocks ordering
  app.get('/api/orders/eligibility', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const patientId = req.auth!.userId!;
      const medicineId = req.query['medicineId'] ? Number(req.query['medicineId']) : null;
      const medicineName = typeof req.query['medicineName'] === 'string' ? req.query['medicineName'].trim() : '';
      const prescriptionId = req.query['prescriptionId'] ? Number(req.query['prescriptionId']) : null;

      const resolvedMed = await resolveMedicineForOrder(medicineId, medicineName);
      if (!resolvedMed) {
        res.json({ eligible: true, isRxRequired: false, prescription: null, reason: null });
        return;
      }

      const patientRxRows = await withDbRetry(() =>
        db
          .select({
            id: prescriptions.id,
            medicineId: prescriptions.medicineId,
            medicineNameSnapshot: prescriptions.medicineNameSnapshot,
            fileName: prescriptions.fileName,
            status: prescriptions.status,
            doctorNotes: prescriptions.doctorNotes,
          })
          .from(prescriptions)
          .where(eq(prescriptions.patientId, patientId))
          .orderBy(desc(prescriptions.createdAt)),
      );

      const matched = patientRxRows.find(
        (rx) =>
          (!prescriptionId || rx.id === prescriptionId) &&
          rxMatchesMedicine(rx, { medicineId: resolvedMed.id, medicineName: resolvedMed.name }),
      );

      res.json({
        eligible: true,
        isRxRequired: Boolean(resolvedMed.isRxRequired),
        prescription: matched
          ? { id: matched.id, fileName: matched.fileName, status: matched.status }
          : null,
        reason: null,
      });
    } catch (error) {
      console.error('Failed to check order eligibility:', error);
      res.status(500).json({ error: 'Unable to verify order eligibility right now.' });
    }
  });

  app.post('/api/order-logs', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const patientId = req.auth!.userId!;
      const medicineName = typeof req.body?.medicineName === 'string' ? req.body.medicineName.trim().slice(0, 120) : '';
      const pharmacyPartner =
        typeof req.body?.pharmacyPartner === 'string' ? req.body.pharmacyPartner.trim().slice(0, 80) : '';
      const redirectUrl = typeof req.body?.redirectUrl === 'string' ? req.body.redirectUrl.trim() : '';
      const medicineId = req.body?.medicineId ? Number(req.body.medicineId) : null;
      const prescriptionId = req.body?.prescriptionId ? Number(req.body.prescriptionId) : null;

      if (!medicineName || !pharmacyPartner || !isValidPharmacyUrl(redirectUrl)) {
        res.status(400).json({ error: 'Valid medicine name, partner, and pharmacy URL are required.' });
        return;
      }

      // Prescription attachment is optional — do NOT block OTC or Rx ordering
      const resolvedMed = await resolveMedicineForOrder(medicineId, medicineName);
      let linkedRxId: number | null = null;
      if (prescriptionId && Number.isInteger(prescriptionId)) {
        const [ownedRx] = await withDbRetry(() =>
          db
            .select({ id: prescriptions.id })
            .from(prescriptions)
            .where(and(eq(prescriptions.id, prescriptionId), eq(prescriptions.patientId, patientId)))
            .limit(1),
        );
        if (ownedRx) linkedRxId = ownedRx.id;
      }

      const [inserted] = await db
        .insert(orderRedirectLogs)
        .values({
          patientId,
          medicineId: resolvedMed?.id ?? medicineId,
          medicineName,
          pharmacyPartner,
          redirectUrl,
        })
        .returning();

      // Record live order entry for Admin Order Management & Analytics
      let createdOrder: typeof orders.$inferSelect | null = null;
      try {
        const unitPrice = resolvedMed?.price ?? 120;
        const orderCode = `MB-${Date.now().toString(36).toUpperCase()}-${crypto.randomInt(100, 999)}`;
        const [ord] = await db
          .insert(orders)
          .values({
            orderCode,
            patientId,
            medicineId: resolvedMed?.id ?? medicineId,
            prescriptionId: linkedRxId,
            medicineName: resolvedMed?.name ?? medicineName,
            quantity: 1,
            unitPrice,
            totalAmount: unitPrice,
            status: 'Pending',
            pharmacyPartner,
            notes: 'Created from patient pharmacy order flow',
          })
          .returning();
        createdOrder = ord;
        emitSyncEvent('order_updated', { entityId: ord.id, patientId, status: ord.status });
      } catch (orderErr) {
        console.warn('Order mirror insert skipped:', orderErr);
      }

      res.status(201).json({
        log: {
          ...inserted,
          orderCode: createdOrder?.orderCode ?? null,
          orderStatus: createdOrder?.status ?? 'Pending',
          orderNotes: createdOrder?.notes ?? null,
          unitPrice: createdOrder?.unitPrice ?? resolvedMed?.price ?? 120,
          totalAmount: createdOrder?.totalAmount ?? resolvedMed?.price ?? 120,
        },
        order: createdOrder,
      });
    } catch (error) {
      console.error('Failed to log order click:', error);
      res.status(500).json({ error: 'Unable to log pharmacy redirect.' });
    }
  });

  app.delete('/api/order-logs/:id', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid order log ID.' });
        return;
      }
      const deleted = await db
        .delete(orderRedirectLogs)
        .where(and(eq(orderRedirectLogs.id, id), eq(orderRedirectLogs.patientId, patientId)))
        .returning({ id: orderRedirectLogs.id });
      if (deleted.length === 0) {
        res.status(404).json({ error: 'Order log not found.' });
        return;
      }
      emitSyncEvent('order_updated', { entityId: id, patientId, status: 'LOG_REMOVED' });
      res.json({ deleted: true, id });
    } catch (error) {
      console.error('Failed to delete order log:', error);
      res.status(500).json({ error: 'Unable to delete order history item.' });
    }
  });

  // ==================== VISION / OCR SCANNING (GEMINI API) ====================

  app.post('/api/scan/prescription', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    try {
      if (!process.env['GEMINI_API_KEY']) {
        res.status(503).json({
          error: 'Prescription vision verification service is not configured. Please check your GEMINI_API_KEY secret.',
        });
        return;
      }
      const dataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
      const parsed = parseImageDataUrl(dataUrl);
      if (!parsed) {
        res.status(400).json({ error: 'Please upload a valid JPEG, PNG, or WebP prescription photo.' });
        return;
      }
      if (parsed.base64.length > 4_800_000) {
        res.status(400).json({ error: 'Prescription photo is too large (max ~3.5 MB).' });
        return;
      }

      const interaction = await geminiClient.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are a careful medical document authenticity and readability checker. Inspect the uploaded image strictly. Only mark isRealPrescription=true if it visibly looks like a real medical prescription (doctor letterhead/name/signature/registration, patient info, Rx symbol, or medication list with dosage instructions). Reject blank pages, random photos, selfies, food, memes, screenshots of unrelated websites, or handwritten doodles. Only mark isClearlyReadable=true if medicine names and key lines are legible and not severely blurry, cropped, or dark.',
        input: [
          {
            type: 'image',
            mime_type: parsed.mimeType,
            data: parsed.base64,
          },
          {
            type: 'text',
            text: 'Analyze whether this image is a genuine, readable medical prescription and extract any clearly visible medicine names and clinic/doctor clue.',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              isRealPrescription: { type: 'boolean' },
              isClearlyReadable: { type: 'boolean' },
              detectedMedicines: { type: 'array', items: { type: 'string' } },
              summary: { type: 'string' },
              warningReason: { type: 'string' },
            },
            required: ['isRealPrescription', 'isClearlyReadable', 'detectedMedicines', 'summary', 'warningReason'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const result = JSON.parse(rawText) as {
        isRealPrescription: boolean;
        isClearlyReadable: boolean;
        detectedMedicines: string[];
        summary: string;
        warningReason: string;
      };
      const verified = Boolean(result.isRealPrescription && result.isClearlyReadable);
      res.json({
        verified,
        isRealPrescription: Boolean(result.isRealPrescription),
        isClearlyReadable: Boolean(result.isClearlyReadable),
        detectedMedicines: Array.isArray(result.detectedMedicines) ? result.detectedMedicines.slice(0, 12) : [],
        summary: typeof result.summary === 'string' ? result.summary.slice(0, 300) : '',
        warningReason: typeof result.warningReason === 'string' ? result.warningReason.slice(0, 300) : '',
      });
    } catch (error) {
      console.error('Prescription scan failed:', error);
      const message = error instanceof Error ? error.message : 'Unable to scan prescription right now.';
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/scan/tablet', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    try {
      if (!process.env['GEMINI_API_KEY']) {
        res.status(503).json({
          error: 'Tablet photo scan service is not configured. Please check your GEMINI_API_KEY secret.',
        });
        return;
      }
      const dataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
      const parsed = parseImageDataUrl(dataUrl);
      if (!parsed) {
        res.status(400).json({ error: 'Please upload a valid JPEG, PNG, or WebP tablet/strip photo.' });
        return;
      }
      if (parsed.base64.length > 4_800_000) {
        res.status(400).json({ error: 'Tablet photo is too large (max ~3.5 MB).' });
        return;
      }

      const interaction = await geminiClient.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You inspect uploaded photos of medicine strips, tablet boxes, blister packs, bottles, or pills. Extract the printed brand name, strength, AND generic/active salt name even if the strip is angled or partially cropped. Set searchQuery to the single cleanest short brand or generic name (e.g. "Dolo 650", "Amoxicillin", "Pan-D", "Cetirizine") WITHOUT packaging noise words like "tablets", "IP", "BP", "strip", "film coated", or manufacturer names. Only set isClearlyReadable=false if the image is truly blank, severely blurred, or completely unreadable.',
        input: [
          {
            type: 'image',
            mime_type: parsed.mimeType,
            data: parsed.base64,
          },
          {
            type: 'text',
            text: 'Read the medicine brand name, strength, and active salt/generic ingredient from this photo. Return a clean short searchQuery for matching against a pharmacy catalogue.',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              isClearlyReadable: { type: 'boolean' },
              isMedicinePhoto: { type: 'boolean' },
              medicineName: { type: 'string' },
              strength: { type: 'string' },
              activeIngredient: { type: 'string' },
              searchQuery: { type: 'string' },
              summary: { type: 'string' },
            },
            required: ['isClearlyReadable', 'isMedicinePhoto', 'medicineName', 'strength', 'activeIngredient', 'searchQuery', 'summary'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const result = JSON.parse(rawText) as {
        isClearlyReadable: boolean;
        isMedicinePhoto: boolean;
        medicineName: string;
        strength: string;
        activeIngredient: string;
        searchQuery: string;
        summary: string;
      };

      const rawMedName = typeof result.medicineName === 'string' ? result.medicineName.slice(0, 100) : '';
      const rawStrength = typeof result.strength === 'string' ? result.strength.slice(0, 60) : '';
      const rawActive = typeof result.activeIngredient === 'string' ? result.activeIngredient.slice(0, 100) : '';
      const rawSearch = typeof result.searchQuery === 'string' ? result.searchQuery.slice(0, 100) : '';

      // Cross-match against the FULL seeded master catalogue using normalized OCR + aliases + fuzzy fallback
      await ensureSeeded();
      const allCatalog = await withDbRetry(() => db.select().from(medicines));
      const candidateQuery = [rawSearch, rawMedName, rawActive, rawStrength].filter(Boolean).join(' ');
      const directMatches = rawSearch ? matchMedicines(rawSearch, allCatalog, { minScore: 30, maxResults: 6 }) : [];
      const brandMatches = rawMedName ? matchMedicines(rawMedName, allCatalog, { minScore: 30, maxResults: 6 }) : [];
      const ingredientMatches = rawActive ? matchMedicines(rawActive, allCatalog, { minScore: 30, maxResults: 6 }) : [];
      const combinedMatches = candidateQuery ? matchMedicines(candidateQuery, allCatalog, { minScore: 28, maxResults: 6 }) : [];

      const mergedById = new Map<number, { medicine: (typeof allCatalog)[number]; score: number; confidence: 'high' | 'medium' | 'low'; matchedBy: string }>();
      for (const m of [...directMatches, ...brandMatches, ...ingredientMatches, ...combinedMatches]) {
        const prev = mergedById.get(m.medicine.id);
        if (!prev || m.score > prev.score) {
          mergedById.set(m.medicine.id, m);
        }
      }
      const rankedCandidates = Array.from(mergedById.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      const bestMatch = rankedCandidates[0];
      const cleanedQuery =
        bestMatch && bestMatch.confidence === 'high'
          ? bestMatch.medicine.name
          : stripNoiseTokens(rawSearch || rawMedName || rawActive) || rawSearch || rawMedName;

      res.json({
        isClearlyReadable: Boolean(result.isClearlyReadable),
        isMedicinePhoto: Boolean(result.isMedicinePhoto),
        medicineName: rawMedName,
        strength: rawStrength,
        activeIngredient: rawActive,
        searchQuery: cleanedQuery,
        summary: typeof result.summary === 'string' ? result.summary.slice(0, 300) : '',
        matchedCandidates: rankedCandidates.map((c) => ({
          id: c.medicine.id,
          name: c.medicine.name,
          strength: c.medicine.strength,
          confidence: c.confidence,
          score: c.score,
          matchedBy: c.matchedBy,
        })),
      });
    } catch (error) {
      console.error('Tablet scan failed:', error);
      const message = error instanceof Error ? error.message : 'Unable to scan tablet photo right now.';
      res.status(502).json({ error: message });
    }
  });

  // ==================== SAVED MEDICINE SEARCHES (WATCHLIST) ====================

  app.get('/api/saved-searches', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const rows = await db
        .select()
        .from(savedMedicineSearches)
        .where(eq(savedMedicineSearches.patientId, patientId))
        .orderBy(desc(savedMedicineSearches.createdAt))
        .limit(50);
      res.json({ searches: rows });
    } catch (error) {
      console.error('Failed to load saved searches:', error);
      res.status(500).json({ error: 'Unable to load saved searches.' });
    }
  });

  app.post('/api/saved-searches', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 140) : '';
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 300) : null;
      if (!query) {
        res.status(400).json({ error: 'Search query cannot be empty.' });
        return;
      }

      const existing = await db
        .select()
        .from(savedMedicineSearches)
        .where(and(eq(savedMedicineSearches.patientId, patientId), ilike(savedMedicineSearches.query, query)))
        .limit(1);

      if (existing.length > 0) {
        res.json({ search: existing[0], duplicate: true });
        return;
      }

      const [inserted] = await db
        .insert(savedMedicineSearches)
        .values({ patientId, query, notes })
        .returning();

      res.status(201).json({ search: inserted, duplicate: false });
    } catch (error) {
      console.error('Failed to save search:', error);
      res.status(500).json({ error: 'Unable to save medicine search.' });
    }
  });

  app.delete('/api/saved-searches/:id', requireAuth, requireRegistered, async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid saved search ID.' });
        return;
      }
      await db
        .delete(savedMedicineSearches)
        .where(and(eq(savedMedicineSearches.id, id), eq(savedMedicineSearches.patientId, patientId)));
      res.json({ deleted: true });
    } catch (error) {
      console.error('Failed to delete saved search:', error);
      res.status(500).json({ error: 'Unable to remove saved search.' });
    }
  });

  // ==================== ADMIN MODULE (RBAC PROTECTED) ====================

  const ADMIN_SETUP_TOKEN_SETTING_KEY = 'admin_setup_token_hash';

  async function getStoredAdminSetupTokenHash(): Promise<string | null> {
    const [row] = await withDbRetry(() =>
      db
        .select({ value: systemSettings.value })
        .from(systemSettings)
        .where(eq(systemSettings.key, ADMIN_SETUP_TOKEN_SETTING_KEY))
        .limit(1),
    );
    return row?.value?.trim() || null;
  }

  async function isValidAdminSetupToken(providedToken: string): Promise<boolean> {
    const candidate = providedToken.trim();
    if (!candidate) return false;
    const envToken = process.env['ADMIN_SETUP_TOKEN']?.trim();
    if (envToken && timingSafeCompareText(candidate, envToken)) return true;
    const storedHash = await getStoredAdminSetupTokenHash();
    if (storedHash && verifySecret(candidate, storedHash)) return true;
    return false;
  }

  // Public admin boot status (tells login UI whether first-run setup claim is open)
  app.get('/api/admin/status', async (_req, res) => {
    try {
      await ensureSeeded();
      const adminCount = await countAdminUsers();
      const envConfigured = isAdminEnvConfigured();
      const envTokenConfigured = Boolean(process.env['ADMIN_SETUP_TOKEN']?.trim());
      const dbTokenConfigured = Boolean(await getStoredAdminSetupTokenHash());
      const setupTokenConfigured = envTokenConfigured || dbTokenConfigured;
      res.json({
        envConfigured,
        hasAdminAccount: adminCount > 0,
        needsSetup: !envConfigured && adminCount === 0,
        canInviteSetup: setupTokenConfigured || (!envConfigured && adminCount === 0),
        setupTokenRequired: setupTokenConfigured && (envConfigured || adminCount > 0),
      });
    } catch (error) {
      console.error('Admin status check failed:', error);
      res.status(500).json({ error: 'Unable to check admin status.' });
    }
  });

  // One-time atomic first-run or invite-token Admin onboarding setup
  app.post('/api/admin/setup', async (req, res) => {
    try {
      await ensureSeeded();
      const providedSetupToken = typeof req.body?.setupToken === 'string' ? req.body.setupToken.trim() : '';
      const existingAdmins = await countAdminUsers();
      const isFreshFirstRun = !isAdminEnvConfigured() && existingAdmins === 0;
      const validInviteToken = await isValidAdminSetupToken(providedSetupToken);

      if (!isFreshFirstRun && !validInviteToken) {
        if (isAdminEnvConfigured() || Boolean(process.env['ADMIN_SETUP_TOKEN']?.trim()) || Boolean(await getStoredAdminSetupTokenHash())) {
          res.status(403).json({ error: 'Valid setup token required to register a new administrator account.' });
          return;
        }
        res.status(409).json({ error: 'An administrator account already exists. Please use Admin Sign In.' });
        return;
      }

      if (isFreshFirstRun && providedSetupToken && providedSetupToken.length < 6) {
        res.status(400).json({ error: 'Admin setup token must be at least 6 characters long.', field: 'setupToken' });
        return;
      }

      const name = typeof req.body?.name === 'string' && req.body.name.trim().length >= 2 ? req.body.name.trim() : 'MediBridge Admin';
      const zodAdminEmail = authEmailFieldSchema.safeParse({ email: typeof req.body?.email === 'string' ? req.body.email : '' });
      if (!zodAdminEmail.success) {
        const parsedErr = extractEmailZodError(zodAdminEmail.error);
        res.status(400).json({ error: parsedErr.error, code: parsedErr.code, field: 'email' });
        return;
      }
      const emailCheck = validateEmailStrict(req.body?.email);
      const usernameCheck = validateUsername(req.body?.username || 'admin');
      const pwCheck = validatePasswordPolicy(req.body?.password);

      if (!emailCheck.valid) {
        res.status(400).json({ error: emailCheck.error, code: emailCheck.code, field: 'email' });
        return;
      }
      if (!usernameCheck.valid) {
        res.status(400).json({ error: usernameCheck.error });
        return;
      }
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.error });
        return;
      }

      const created = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(99887766)`);
        const [adminCountRow] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(eq(users.role, 'ADMIN'));
        if (!validInviteToken && Number(adminCountRow?.count ?? 0) > 0) {
          throw new Error('ADMIN_ALREADY_EXISTS');
        }
        const [emailTaken] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, emailCheck.normalized))
          .limit(1);
        if (emailTaken) {
          throw new Error('EMAIL_TAKEN');
        }
        const [userDup] = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.usernameLower, usernameCheck.lower))
          .limit(1);
        if (userDup) {
          throw new Error('USERNAME_TAKEN');
        }
        const [inserted] = await tx
          .insert(users)
          .values({
            uid: `admin_${crypto.randomUUID()}`,
            email: emailCheck.normalized,
            username: usernameCheck.normalized,
            usernameLower: usernameCheck.lower,
            name,
            passwordHash: hashSecret(req.body.password),
            role: 'ADMIN',
            status: 'ACTIVE',
            emailVerified: true,
          })
          .returning();
        if (inserted.passwordHash) {
          await tx.insert(passwordHistory).values({ userId: inserted.id, passwordHash: inserted.passwordHash });
        }
        if (isFreshFirstRun && providedSetupToken) {
          const tokenHash = hashSecret(providedSetupToken);
          await tx
            .insert(systemSettings)
            .values({
              key: ADMIN_SETUP_TOKEN_SETTING_KEY,
              value: tokenHash,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: systemSettings.key,
              set: { value: tokenHash, updatedAt: new Date() },
            });
        }
        return inserted;
      });

      await logAdminAction(
        { uid: created.uid, userId: created.id, email: created.email, role: 'ADMIN', source: 'session' },
        'ADMIN_SETUP',
        'user',
        created.id,
        'Initial administrator account created',
      );

      const token = signSessionToken({
        userId: created.id,
        uid: created.uid,
        email: created.email,
        role: 'ADMIN',
        portal: 'admin',
      });
      const refresh = signRefreshToken({
        userId: created.id,
        uid: created.uid,
        email: created.email,
        role: 'ADMIN',
        portal: 'admin',
      });
      const fullUser = await fetchFullUser(created.id);
      setSessionCookie(res, token, req);
      res.status(201).json({ token, refreshToken: refresh.token, user: fullUser });
    } catch (error) {
      if (error instanceof Error && error.message === 'ADMIN_ALREADY_EXISTS') {
        res.status(409).json({ error: 'Administrator setup has already been completed.' });
        return;
      }
      if (error instanceof Error && error.message === 'EMAIL_TAKEN') {
        res.status(409).json({ error: 'That email is already registered to a patient account.' });
        return;
      }
      if (error instanceof Error && error.message === 'USERNAME_TAKEN') {
        res.status(409).json({ error: 'Username already taken' });
        return;
      }
      console.error('Admin setup failed:', error);
      res.status(500).json({ error: 'Unable to complete administrator setup.' });
    }
  });

  // Server-verified Admin Login (rate-limited, timing-safe, supports ADMIN_PASSWORD env override or DB ADMIN scrypt hash)
  app.post('/api/admin/login', async (req, res) => {
    const ip = getClientIp(req);
    const adminLimitKey = `admin_login:ip:${ip}`;
    try {
      const ipLimit = checkRateLimit(adminLimitKey, { windowMs: 15 * 60 * 1000, maxRequests: 15 });
      if (!ipLimit.allowed) {
        applyRateLimitHeaders(res, ipLimit.retryAfterSeconds);
        logAuthEvent('auth.admin_login_locked', { ip, retryAfterSeconds: ipLimit.retryAfterSeconds });
        res.status(429).json({
          error: `Too many administrator sign-in attempts. Please wait ${ipLimit.retryAfterSeconds}s.`,
          code: 'RATE_LIMITED',
          retryAfterSeconds: ipLimit.retryAfterSeconds,
        });
        return;
      }

      await ensureSeeded();
      const rawIdentifier = String(req.body?.email ?? req.body?.identifier ?? '').trim().toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!password) {
        res.status(400).json({ error: 'Administrator password is required.' });
        return;
      }
      if (rawIdentifier.includes('@')) {
        const zodAdminLogin = authEmailFieldSchema.safeParse({ email: rawIdentifier });
        if (!zodAdminLogin.success) {
          const parsedErr = extractEmailZodError(zodAdminLogin.error);
          res.status(400).json({ error: parsedErr.error, code: parsedErr.code, field: 'email' });
          return;
        }
      }

      const envPassword = process.env['ADMIN_PASSWORD']?.trim();
      const envEmail = process.env['ADMIN_EMAIL']?.trim().toLowerCase() || 'admin@medibridge.local';

      // Path 1: Environment-configured admin password (checked via timing-safe comparison)
      if (envPassword && timingSafeCompareText(password, envPassword)) {
        if (rawIdentifier && rawIdentifier !== envEmail && rawIdentifier !== 'admin') {
          recordAuthFailure(adminLimitKey, { freeAttempts: 5, baseLockMs: 60_000, maxLockMs: 30 * 60 * 1000 });
          res.status(401).json({ error: 'Invalid administrator credentials.' });
          return;
        }
        clearAuthFailures(adminLimitKey);
        let [adminRow] = await db.select().from(users).where(sql`lower(${users.email}) = ${envEmail}`).limit(1);
        if (!adminRow) {
          const [created] = await db
            .insert(users)
            .values({
              uid: `admin_${crypto.randomUUID()}`,
              email: envEmail,
              username: 'admin',
              usernameLower: 'admin',
              name: 'MediBridge Administrator',
              role: 'ADMIN',
              status: 'ACTIVE',
              emailVerified: true,
            })
            .returning();
          adminRow = created;
        } else if (adminRow.role !== 'ADMIN') {
          const [promoted] = await db
            .update(users)
            .set({ role: 'ADMIN', status: 'ACTIVE' })
            .where(eq(users.id, adminRow.id))
            .returning();
          adminRow = promoted;
        }
        const token = signSessionToken({
          userId: adminRow.id,
          uid: adminRow.uid,
          email: adminRow.email,
          role: 'ADMIN',
          portal: 'admin',
        });
        const refresh = signRefreshToken({
          userId: adminRow.id,
          uid: adminRow.uid,
          email: adminRow.email,
          role: 'ADMIN',
          portal: 'admin',
        });
        await logAdminAction(
          { uid: adminRow.uid, userId: adminRow.id, email: adminRow.email, role: 'ADMIN', source: 'session' },
          'ADMIN_LOGIN',
          'auth',
          adminRow.id,
          'Signed in via server-configured admin password',
        );
        const fullUser = await fetchFullUser(adminRow.id);
        setSessionCookie(res, token, req);
        res.json({ token, refreshToken: refresh.token, user: fullUser });
        return;
      }

      // Path 2: DB ADMIN account lookup (case-insensitive email/username + scrypt verification)
      const [candidate] = rawIdentifier
        ? await withDbRetry(() =>
            db
              .select()
              .from(users)
              .where(
                or(sql`lower(${users.email}) = ${rawIdentifier}`, eq(users.usernameLower, rawIdentifier)),
              )
              .limit(1),
          )
        : await withDbRetry(() => db.select().from(users).where(eq(users.role, 'ADMIN')).limit(1));

      const passwordOk = candidate?.passwordHash
        ? verifySecret(password, candidate.passwordHash)
        : (verifySecret(password, DUMMY_PASSWORD_HASH), false);

      if (!candidate || candidate.role !== 'ADMIN' || !passwordOk) {
        const fail = recordAuthFailure(adminLimitKey, { freeAttempts: 5, baseLockMs: 60_000, maxLockMs: 30 * 60 * 1000 });
        logAuthEvent('auth.admin_login_failed', {
          ip,
          reason: !candidate ? 'not_found' : candidate.role !== 'ADMIN' ? 'not_admin' : 'invalid_password',
          locked: fail.locked,
          failures: fail.failures,
        });
        res.status(401).json({ error: 'Invalid administrator credentials.' });
        return;
      }
      if (candidate.status === 'SUSPENDED') {
        res.status(403).json({ error: 'This administrator account is suspended.' });
        return;
      }

      clearAuthFailures(adminLimitKey);

      if (candidate.passwordHash && isLegacyPasswordHash(candidate.passwordHash)) {
        try {
          const upgradedHash = hashSecret(password);
          await db.transaction(async (tx) => {
            await tx.update(users).set({ passwordHash: upgradedHash }).where(eq(users.id, candidate.id));
            await tx.insert(passwordHistory).values({ userId: candidate.id, passwordHash: upgradedHash });
          });
        } catch {
          // Non-fatal
        }
      }

      const token = signSessionToken({
        userId: candidate.id,
        uid: candidate.uid,
        email: candidate.email,
        role: 'ADMIN',
        portal: 'admin',
      });
      const refresh = signRefreshToken({
        userId: candidate.id,
        uid: candidate.uid,
        email: candidate.email,
        role: 'ADMIN',
        portal: 'admin',
      });
      await logAdminAction(
        { uid: candidate.uid, userId: candidate.id, email: candidate.email, role: 'ADMIN', source: 'session' },
        'ADMIN_LOGIN',
        'auth',
        candidate.id,
        'Signed in via password verification',
      );
      const fullUser = await fetchFullUser(candidate.id);
      setSessionCookie(res, token, req);
      res.json({ token, refreshToken: refresh.token, user: fullUser });
    } catch (error) {
      logAuthEvent('auth.admin_login_error', {
        ip,
        message: error instanceof Error ? error.message : 'unknown_error',
      });
      res.status(500).json({ error: 'Unable to sign in as administrator.' });
    }
  });

  const adminGuard = [requireAdmin];

  // Admin Forgot Password (rate-limited, strict letter-first Zod email validation, anti-enumeration neutral response)
  app.post('/api/admin/forgot-password', async (req, res) => {
    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`admin_forgot:ip:${ip}`, { windowMs: 15 * 60 * 1000, maxRequests: 10 });
    if (!ipLimit.allowed) {
      applyRateLimitHeaders(res, ipLimit.retryAfterSeconds);
      res.status(429).json({
        error: `Too many password reset requests. Please wait ${ipLimit.retryAfterSeconds}s and try again.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: ipLimit.retryAfterSeconds,
      });
      return;
    }

    try {
      const parsedForgot = forgotPasswordBodySchema.safeParse({
        email: typeof req.body?.email === 'string' ? req.body.email : '',
      });
      if (!parsedForgot.success) {
        const parsedErr = extractEmailZodError(parsedForgot.error);
        res.status(400).json({ error: parsedErr.error, code: parsedErr.code, field: 'email' });
        return;
      }
      const normalizedEmail = parsedForgot.data.email;

      const cooldownKey = `admin_forgot_pw:${normalizedEmail}`;
      const waitSec = getCooldownRemainingSeconds(cooldownKey);
      if (waitSec > 0) {
        applyRateLimitHeaders(res, waitSec);
        res.status(429).json({
          error: `Please wait ${waitSec}s before requesting another password reset link.`,
          code: 'COOLDOWN_ACTIVE',
          retryAfterSeconds: waitSec,
        });
        return;
      }
      setCooldown(cooldownKey, 60);

      const neutralMessage = 'If an admin account exists for that email, a password reset link has been sent.';

      const [adminRow] = await withDbRetry(() =>
        db
          .select({ id: users.id, name: users.name, email: users.email, role: users.role, status: users.status })
          .from(users)
          .where(and(sql`lower(${users.email}) = ${normalizedEmail}`, eq(users.role, 'ADMIN')))
          .limit(1),
      );

      if (!adminRow || adminRow.status === 'SUSPENDED') {
        logAuthEvent('auth.admin_forgot_password_accepted', {
          ip,
          email: maskIdentifierForLog(normalizedEmail),
          matched: false,
        });
        res.json({ sent: true, retryAfterSeconds: 60, message: neutralMessage });
        return;
      }

      await withDbRetry(() =>
        db
          .update(passwordResetTokens)
          .set({ usedAt: new Date() })
          .where(and(eq(passwordResetTokens.userId, adminRow.id), isNull(passwordResetTokens.usedAt))),
      );

      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await withDbRetry(() =>
        db.insert(passwordResetTokens).values({
          userId: adminRow.id,
          tokenHash,
          expiresAt,
        }),
      );

      const resetUrl = `${getAppBaseUrl(req)}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const emailResult = await sendEmailViaResend(
        adminRow.email,
        'Reset your MediBridge administrator password',
        `<p>Hello ${escapeHtml(adminRow.name)},</p><p>A password reset was requested for your MediBridge administrator account. Click the single-use link below to choose a new password (valid for 30 minutes):</p><p><a href="${resetUrl}">Reset Administrator Password</a></p><p>If you did not request this, you can safely ignore this email.</p>`,
      );

      logAuthEvent('auth.admin_forgot_password_accepted', {
        ip,
        userId: adminRow.id,
        matched: true,
        emailSent: emailResult.ok,
        emailReason: emailResult.reason ?? null,
      });

      res.json({
        sent: true,
        retryAfterSeconds: 60,
        message: neutralMessage,
      });
    } catch (error) {
      logAuthEvent('auth.admin_forgot_password_error', {
        ip,
        message: error instanceof Error ? error.message : 'unknown_error',
      });
      res.status(500).json({ error: 'Unable to initiate administrator password reset right now.' });
    }
  });

  // Admin Change Password (strictly role-gated to ADMIN, verifies current password or env override, blocks reuse, revokes all sessions)
  app.post('/api/admin/change-password', ...adminGuard, async (req: AuthRequest, res) => {
    const ip = getClientIp(req);
    const adminId = req.auth!.userId!;
    const failKey = `admin_change_pw:${adminId}:${ip}`;

    const limit = checkRateLimit(failKey, { windowMs: 15 * 60 * 1000, maxRequests: 15 });
    if (!limit.allowed) {
      applyRateLimitHeaders(res, limit.retryAfterSeconds);
      res.status(429).json({
        error: `Too many password change attempts. Please wait ${limit.retryAfterSeconds}s and try again.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds: limit.retryAfterSeconds,
      });
      return;
    }

    try {
      const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const confirmPassword =
        typeof req.body?.confirmNewPassword === 'string'
          ? req.body.confirmNewPassword
          : typeof req.body?.confirmPassword === 'string'
            ? req.body.confirmPassword
            : '';

      if (!currentPassword) {
        res.status(400).json({ error: 'Please enter your current password.', field: 'currentPassword' });
        return;
      }
      const pwCheck = validatePasswordPolicy(newPassword);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.error, field: 'newPassword' });
        return;
      }
      if (!confirmPassword || newPassword !== confirmPassword) {
        res.status(400).json({ error: 'New password and confirm password do not match.', field: 'confirmNewPassword' });
        return;
      }
      if (newPassword === currentPassword) {
        res.status(400).json({
          error: 'New password must be different from your current password.',
          code: 'PASSWORD_SAME_AS_CURRENT',
          field: 'newPassword',
        });
        return;
      }

      const [adminRow] = await db.select().from(users).where(eq(users.id, adminId)).limit(1);
      if (!adminRow || adminRow.role !== 'ADMIN') {
        res.status(403).json({ error: 'Administrator access required.' });
        return;
      }

      const envPassword = process.env['ADMIN_PASSWORD']?.trim();
      let currentOk = false;
      if (adminRow.passwordHash) {
        currentOk = verifySecret(currentPassword, adminRow.passwordHash);
      } else if (envPassword) {
        currentOk = timingSafeCompareText(currentPassword, envPassword);
      } else {
        res.status(400).json({
          error: 'No local administrator password is set. Use Forgot Password to configure one.',
          field: 'currentPassword',
        });
        return;
      }

      if (!currentOk) {
        recordAuthFailure(failKey, { freeAttempts: 5, baseLockMs: 60_000, maxLockMs: 30 * 60 * 1000 });
        logAuthEvent('auth.admin_change_password_failed', { userId: adminId, ip, reason: 'invalid_current_password' });
        res.status(401).json({
          error: 'Current password is incorrect.',
          code: 'INVALID_CURRENT_PASSWORD',
          field: 'currentPassword',
        });
        return;
      }

      const reused = await isPasswordReused(db, adminId, newPassword, adminRow.passwordHash);
      if (reused) {
        res.status(400).json({ error: PASSWORD_REUSED_ERROR, code: 'PASSWORD_REUSED', field: 'newPassword' });
        return;
      }

      clearAuthFailures(failKey);
      const nextHash = hashSecret(newPassword);
      await db.transaction(async (tx) => {
        await ensureHashInPasswordHistory(tx, adminId, adminRow.passwordHash);
        await tx.insert(passwordHistory).values({ userId: adminId, passwordHash: nextHash });
        await tx.update(users).set({ passwordHash: nextHash }).where(eq(users.id, adminId));
        await revokeUserSessions(tx, adminId);
      });

      await logAdminAction(
        req.auth!,
        'ADMIN_PASSWORD_CHANGED',
        'auth',
        adminId,
        'Administrator password updated and active sessions revoked',
      );
      logAuthEvent('auth.admin_change_password_success', { userId: adminId, ip });

      res.json({
        changed: true,
        requiresRelogin: true,
        envOverrideActive: isAdminEnvConfigured(),
        message: 'Administrator password updated successfully. Please sign in again with your new password.',
      });
    } catch (error) {
      logAuthEvent('auth.admin_change_password_error', {
        userId: adminId,
        ip,
        message: error instanceof Error ? error.message : 'unknown_error',
      });
      res.status(500).json({ error: 'Unable to update administrator password right now.' });
    }
  });

  // Admin Overview KPIs, Live Charts, Notifications
  app.get('/api/admin/overview', ...adminGuard, async (_req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const [allMeds, allOrders, allUsers, allRx, recentDoseLogRows] = await Promise.all([
        withDbRetry(() => db.select().from(medicines)),
        withDbRetry(() => db.select().from(orders).orderBy(desc(orders.createdAt))),
        withDbRetry(() =>
          db
            .select({ id: users.id, name: users.name, email: users.email, role: users.role, status: users.status, createdAt: users.createdAt })
            .from(users)
            .where(eq(users.role, 'PATIENT')),
        ),
        withDbRetry(() =>
          db
            .select({
              id: prescriptions.id,
              status: prescriptions.status,
              medicineNameSnapshot: prescriptions.medicineNameSnapshot,
              fileName: prescriptions.fileName,
              createdAt: prescriptions.createdAt,
            })
            .from(prescriptions)
            .orderBy(desc(prescriptions.createdAt)),
        ),
        withDbRetry(() =>
          db
            .select({
              id: doseLogs.id,
              medicineName: reminders.medicineName,
              scheduledDate: doseLogs.scheduledDate,
              scheduledTime: doseLogs.scheduledTime,
              status: doseLogs.status,
              loggedAt: doseLogs.loggedAt,
              patientName: users.name,
            })
            .from(doseLogs)
            .innerJoin(reminders, eq(doseLogs.reminderId, reminders.id))
            .innerJoin(users, eq(doseLogs.patientId, users.id))
            .orderBy(desc(doseLogs.loggedAt))
            .limit(20),
        ),
      ]);

      const lowStockMedicines = allMeds.filter(
        (m) => m.stockQuantity != null && m.lowStockThreshold != null && m.stockQuantity <= m.lowStockThreshold,
      );
      const pendingPrescriptions = allRx.filter((r) => r.status === 'PENDING');

      // Daily customers (last 7 days)
      const dailyCustomerMap = new Map<string, { label: string; date: string; customers: number; activeOrders: number }>();
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
        const key = formatLocalDateISO(d);
        dailyCustomerMap.set(key, {
          label: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
          date: key,
          customers: 0,
          activeOrders: 0,
        });
      }

      // Weekly customers (last 4 weeks)
      const nowMs = Date.now();
      const weeklyCustomerBuckets = [3, 2, 1, 0].map((w) => ({
        label: w === 0 ? 'This Week' : `${w}w ago`,
        minMs: nowMs - (w + 1) * 7 * 86400000,
        maxMs: nowMs - w * 7 * 86400000,
        customers: 0,
        activeOrders: 0,
      }));

      // Monthly customers (last 6 months)
      const monthlyCustomerMap = new Map<string, { label: string; date: string; customers: number; activeOrders: number }>();
      for (let i = 5; i >= 0; i--) {
        const d = new Date();
        d.setDate(1);
        d.setMonth(d.getMonth() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        monthlyCustomerMap.set(key, {
          label: d.toLocaleDateString('en-IN', { month: 'short' }),
          date: key,
          customers: 0,
          activeOrders: 0,
        });
      }

      for (const customer of allUsers) {
        const created = new Date(customer.createdAt);
        const createdMs = created.getTime();
        const dayKey = formatLocalDateISO(created);
        const dEntry = dailyCustomerMap.get(dayKey);
        if (dEntry) dEntry.customers += 1;
        const wEntry = weeklyCustomerBuckets.find((b) => createdMs >= b.minMs && createdMs <= b.maxMs);
        if (wEntry) wEntry.customers += 1;
        const monthKey = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`;
        const mEntry = monthlyCustomerMap.get(monthKey);
        if (mEntry) mEntry.customers += 1;
      }

      const medRankMap = new Map<string, { medicineName: string; orders: number; quantity: number }>();
      for (const ord of allOrders) {
        if (ord.status === 'Cancelled') continue;
        const created = new Date(ord.createdAt);
        const createdMs = created.getTime();
        const dayKey = formatLocalDateISO(created);
        const dEntry = dailyCustomerMap.get(dayKey);
        if (dEntry) dEntry.activeOrders += 1;
        const wEntry = weeklyCustomerBuckets.find((b) => createdMs >= b.minMs && createdMs <= b.maxMs);
        if (wEntry) wEntry.activeOrders += 1;
        const monthKey = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`;
        const mEntry = monthlyCustomerMap.get(monthKey);
        if (mEntry) mEntry.activeOrders += 1;

        const prevMed = medRankMap.get(ord.medicineName) ?? {
          medicineName: ord.medicineName,
          orders: 0,
          quantity: 0,
        };
        prevMed.orders += 1;
        prevMed.quantity += Number(ord.quantity || 1);
        medRankMap.set(ord.medicineName, prevMed);
      }

      const categoryMap = new Map<string, number>();
      for (const med of allMeds) {
        categoryMap.set(med.category, (categoryMap.get(med.category) ?? 0) + 1);
      }
      const stockByCategory = Array.from(categoryMap.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6);

      const notifications = [
        ...allOrders
          .filter((o) => o.status === 'Pending')
          .slice(0, 5)
          .map((o) => ({
            id: `order-${o.id}`,
            type: 'ORDER' as const,
            title: `New order ${o.orderCode}`,
            detail: `${o.medicineName} · Qty ${o.quantity}`,
            createdAt: o.createdAt,
            severity: 'info' as const,
          })),
        ...pendingPrescriptions.slice(0, 5).map((r) => ({
          id: `rx-${r.id}`,
          type: 'PRESCRIPTION' as const,
          title: 'Pending prescription review',
          detail: r.medicineNameSnapshot || r.fileName,
          createdAt: r.createdAt,
          severity: 'warning' as const,
        })),
        ...lowStockMedicines.slice(0, 5).map((m) => ({
          id: `low-${m.id}`,
          type: 'LOW_STOCK' as const,
          title: `Low stock: ${m.name}`,
          detail: `${m.stockQuantity} units remaining (threshold ${m.lowStockThreshold})`,
          createdAt: m.createdAt,
          severity: 'danger' as const,
        })),
      ];

      res.json({
        kpis: {
          totalMedicines: allMeds.length,
          totalOrders: allOrders.length,
          registeredCustomers: allUsers.length,
          pendingPrescriptions: pendingPrescriptions.length,
          lowStockMedicines: lowStockMedicines.length,
        },
        charts: {
          dailyCustomers: Array.from(dailyCustomerMap.values()),
          weeklyCustomers: weeklyCustomerBuckets.map(({ label, customers, activeOrders }) => ({
            label,
            customers,
            activeOrders,
          })),
          monthlyCustomers: Array.from(monthlyCustomerMap.values()),
          stockByCategory,
        },
        topMedicines: Array.from(medRankMap.values()).sort((a, b) => b.orders - a.orders).slice(0, 8),
        lowStockPreview: lowStockMedicines.slice(0, 8),
        recentDoseLogs: recentDoseLogRows,
        notifications,
      });
    } catch (error) {
      console.error('Admin overview failed:', error);
      res.status(500).json({ error: 'Unable to load admin overview.' });
    }
  });

  // Administrator Profile (GET & PATCH Name + Age with strict validation)
  app.get('/api/admin/profile', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const fullUser = await fetchFullUser(req.auth!.userId!);
      if (!fullUser || fullUser.role !== 'ADMIN') {
        res.status(404).json({ error: 'Administrator profile not found.' });
        return;
      }
      res.json({ user: fullUser });
    } catch (error) {
      console.error('Admin profile fetch failed:', error);
      res.status(500).json({ error: 'Unable to load administrator profile.' });
    }
  });

  app.patch('/api/admin/profile', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const userId = req.auth!.userId!;
      const body = req.body ?? {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name || name.length < 2 || name.length > 80) {
        res.status(400).json({ error: 'Full name must be between 2 and 80 characters.', field: 'name' });
        return;
      }

      let parsedAge: number | null = null;
      if (body.age !== undefined && body.age !== null && String(body.age).trim() !== '') {
        const rawAge = Number(body.age);
        if (!Number.isInteger(rawAge) || rawAge < 18 || rawAge > 120) {
          res.status(400).json({ error: 'Age must be a whole number between 18 and 120.', field: 'age' });
          return;
        }
        parsedAge = rawAge;
      }

      await db
        .update(users)
        .set({ name, age: parsedAge })
        .where(eq(users.id, userId));

      await logAdminAction(
        req.auth,
        'ADMIN_PROFILE_UPDATED',
        'user',
        userId,
        `Updated administrator profile (age: ${parsedAge ?? 'unset'})`,
      );

      const fullUser = await fetchFullUser(userId);
      emitSyncEvent('customer_updated', { entityId: userId, patientId: userId, status: 'ADMIN_PROFILE_UPDATED' });
      res.json({ user: fullUser });
    } catch (error) {
      console.error('Admin profile update failed:', error);
      res.status(500).json({ error: 'Unable to update administrator profile.' });
    }
  });

  // Admin Medicine CRUD
  app.get('/api/admin/medicines', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
      const category = typeof req.query['category'] === 'string' ? req.query['category'].trim() : '';
      const sort = typeof req.query['sort'] === 'string' ? req.query['sort'] : 'name_asc';

      let rows = await withDbRetry(() => db.select().from(medicines));
      if (q) {
        rows = rows.filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            m.genericName.toLowerCase().includes(q) ||
            m.activeIngredient.toLowerCase().includes(q) ||
            m.manufacturer.toLowerCase().includes(q) ||
            m.category.toLowerCase().includes(q),
        );
      }
      if (category && category !== 'ALL') {
        rows = rows.filter((m) => m.category === category);
      }
      rows.sort((a, b) => {
        if (sort === 'price_desc') return b.price - a.price;
        if (sort === 'price_asc') return a.price - b.price;
        if (sort === 'stock_asc') return (a.stockQuantity ?? Number.MAX_SAFE_INTEGER) - (b.stockQuantity ?? Number.MAX_SAFE_INTEGER);
        if (sort === 'expiry_asc') return (a.expiryDate || '9999-99-99').localeCompare(b.expiryDate || '9999-99-99');
        return a.name.localeCompare(b.name);
      });
      res.json({ medicines: rows });
    } catch (error) {
      console.error('Admin medicines list failed:', error);
      res.status(500).json({ error: 'Unable to load medicines.' });
    }
  });

  app.post('/api/admin/medicines', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const b = req.body ?? {};
      const name = typeof b.name === 'string' ? b.name.trim() : '';
      if (!name) {
        res.status(400).json({ error: 'Medicine name is required.', field: 'name' });
        return;
      }
      const category = typeof b.category === 'string' && b.category.trim() ? b.category.trim() : 'General';
      const dosageForm = typeof b.dosageForm === 'string' && b.dosageForm.trim() ? b.dosageForm.trim() : 'Tablet';
      const strength = typeof b.strength === 'string' && b.strength.trim() ? b.strength.trim() : 'Standard';
      const manufacturer =
        typeof b.manufacturer === 'string' && b.manufacturer.trim() ? b.manufacturer.trim() : 'MediBridge Catalog';
      const usedFor = typeof b.usedFor === 'string' && b.usedFor.trim() ? b.usedFor.trim() : '';
      const genericName = typeof b.genericName === 'string' && b.genericName.trim() ? b.genericName.trim() : name;
      const activeIngredient =
        typeof b.activeIngredient === 'string' && b.activeIngredient.trim() ? b.activeIngredient.trim() : genericName;
      const stockQuantity =
        b.stockQuantity === undefined || b.stockQuantity === null || b.stockQuantity === ''
          ? null
          : Number.isFinite(Number(b.stockQuantity))
            ? Math.max(0, Math.min(100000, Math.floor(Number(b.stockQuantity))))
            : null;
      const lowStockThreshold =
        b.lowStockThreshold === undefined || b.lowStockThreshold === null || b.lowStockThreshold === ''
          ? null
          : Number.isFinite(Number(b.lowStockThreshold))
            ? Math.max(0, Math.min(10000, Math.floor(Number(b.lowStockThreshold))))
            : null;
      const expiryDate = isValidDateISO(b.expiryDate) ? b.expiryDate : null;
      const isRxRequired = Boolean(b.isRxRequired);
      const symptoms = Array.isArray(b.symptoms)
        ? b.symptoms.map((s: unknown) => String(s).trim()).filter(Boolean)
        : typeof b.symptoms === 'string' && b.symptoms.trim()
          ? b.symptoms.split(',').map((s: string) => s.trim()).filter(Boolean)
          : [category.toLowerCase()];

      const limits = getDefaultDosageLimitForMedicine(name, strength, dosageForm);
      const imageUrl = sanitizeMedicineImageInput(b.imageUrl, dosageForm, name);

      const [inserted] = await db
        .insert(medicines)
        .values({
          name,
          genericName,
          activeIngredient,
          strength,
          dosageForm,
          category,
          isRxRequired,
          symptoms: symptoms.length > 0 ? symptoms : ['general care'],
          usedFor: usedFor || `Listed in MediBridge catalog (${name})`,
          manufacturer,
          imageUrl,
          typicalUnitCount: Math.max(1, Math.floor(Number(b.typicalUnitCount) || 10)),
          maxDailyDosage: typeof b.maxDailyDosage === 'string' && b.maxDailyDosage.trim() ? b.maxDailyDosage.trim() : limits.maxDailyDosage,
          maxDailyDoses: Number(b.maxDailyDoses) > 0 ? Math.floor(Number(b.maxDailyDoses)) : limits.maxDailyDoses,
          notes: typeof b.notes === 'string' && b.notes.trim() ? b.notes.trim() : null,
          stockQuantity,
          lowStockThreshold,
          expiryDate,
        })
        .returning();

      await logAdminAction(req.auth, 'MEDICINE_CREATED', 'medicine', inserted.id, `Added ${inserted.name}`);
      emitSyncEvent('medicine_updated', { entityId: inserted.id });
      res.status(201).json({ medicine: inserted });
    } catch (error) {
      console.error('Admin add medicine failed:', error);
      res.status(500).json({ error: 'Unable to create medicine.' });
    }
  });

  app.patch('/api/admin/medicines/:id', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid medicine ID.' });
        return;
      }
      const [existing] = await db.select().from(medicines).where(eq(medicines.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Medicine not found.' });
        return;
      }
      const b = req.body ?? {};
      const updates: Partial<typeof medicines.$inferInsert> = {};
      if (typeof b.name === 'string') {
        const trimmedName = b.name.trim();
        if (!trimmedName) {
          res.status(400).json({ error: 'Medicine name cannot be empty.', field: 'name' });
          return;
        }
        updates.name = trimmedName;
      }
      if (typeof b.genericName === 'string' && b.genericName.trim()) updates.genericName = b.genericName.trim();
      if (typeof b.activeIngredient === 'string' && b.activeIngredient.trim()) updates.activeIngredient = b.activeIngredient.trim();
      if (typeof b.strength === 'string' && b.strength.trim()) updates.strength = b.strength.trim();
      if (typeof b.dosageForm === 'string' && b.dosageForm.trim()) updates.dosageForm = b.dosageForm.trim();
      if (typeof b.category === 'string' && b.category.trim()) updates.category = b.category.trim();
      if (typeof b.usedFor === 'string') updates.usedFor = b.usedFor.trim() || existing.usedFor;
      if (typeof b.notes === 'string') updates.notes = b.notes.trim() || null;
      if (b.stockQuantity === null || b.stockQuantity === '') {
        updates.stockQuantity = null;
      } else if (b.stockQuantity !== undefined && Number.isFinite(Number(b.stockQuantity))) {
        updates.stockQuantity = Math.max(0, Math.min(100000, Math.floor(Number(b.stockQuantity))));
      }
      if (b.lowStockThreshold === null || b.lowStockThreshold === '') {
        updates.lowStockThreshold = null;
      } else if (b.lowStockThreshold !== undefined && Number.isFinite(Number(b.lowStockThreshold))) {
        updates.lowStockThreshold = Math.max(0, Math.min(10000, Math.floor(Number(b.lowStockThreshold))));
      }
      if (b.expiryDate === null || b.expiryDate === '') updates.expiryDate = null;
      else if (isValidDateISO(b.expiryDate)) updates.expiryDate = b.expiryDate;
      if (b.imageUrl !== undefined) {
        updates.imageUrl = sanitizeMedicineImageInput(
          b.imageUrl,
          updates.dosageForm ?? existing.dosageForm,
          updates.name ?? existing.name,
        );
      }

      if (Object.keys(updates).length === 0) {
        res.json({ medicine: existing });
        return;
      }
      const [updated] = await db.update(medicines).set(updates).where(eq(medicines.id, id)).returning();
      await logAdminAction(req.auth, 'MEDICINE_UPDATED', 'medicine', id, `Updated ${updated.name}`);
      emitSyncEvent('medicine_updated', { entityId: updated.id });
      res.json({ medicine: updated });
    } catch (error) {
      console.error('Admin update medicine failed:', error);
      res.status(500).json({ error: 'Unable to update medicine.' });
    }
  });

  app.delete('/api/admin/medicines/:id', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid medicine ID.' });
        return;
      }
      const [deleted] = await db.delete(medicines).where(eq(medicines.id, id)).returning();
      if (!deleted) {
        res.status(404).json({ error: 'Medicine not found.' });
        return;
      }
      await logAdminAction(req.auth, 'MEDICINE_DELETED', 'medicine', id, `Deleted ${deleted.name}`);
      emitSyncEvent('medicine_updated', { entityId: id });
      res.json({ deleted: true, id });
    } catch (error) {
      console.error('Admin delete medicine failed:', error);
      res.status(500).json({ error: 'Unable to delete medicine.' });
    }
  });

  // Admin Inventory
  app.get('/api/admin/inventory', ...adminGuard, async (_req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const rows = await withDbRetry(() => db.select().from(medicines).orderBy(medicines.name));
      const nowMs = Date.now();
      const items = rows.map((m) => {
        const expMs = m.expiryDate ? new Date(`${m.expiryDate}T00:00:00`).getTime() : null;
        const daysToExpiry = expMs && Number.isFinite(expMs) ? Math.ceil((expMs - nowMs) / 86400000) : null;
        const status =
          m.stockQuantity === 0
            ? 'OUT_OF_STOCK'
            : daysToExpiry !== null && daysToExpiry < 0
              ? 'EXPIRED'
              : daysToExpiry !== null && daysToExpiry <= 30
                ? 'EXPIRING_SOON'
                : m.stockQuantity != null && m.lowStockThreshold != null && m.stockQuantity <= m.lowStockThreshold
                  ? 'LOW_STOCK'
                  : 'IN_STOCK';
        return { ...m, daysToExpiry, inventoryStatus: status };
      });
      res.json({ items });
    } catch (error) {
      console.error('Admin inventory failed:', error);
      res.status(500).json({ error: 'Unable to load inventory.' });
    }
  });

  app.patch('/api/admin/inventory/:id', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid medicine ID.' });
        return;
      }
      const updates: Partial<typeof medicines.$inferInsert> = {};
      if (req.body?.stockQuantity !== undefined) {
        updates.stockQuantity = Math.max(0, Math.min(100000, Math.floor(Number(req.body.stockQuantity) || 0)));
      }
      if (req.body?.lowStockThreshold !== undefined) {
        updates.lowStockThreshold = Math.max(0, Math.min(10000, Math.floor(Number(req.body.lowStockThreshold) || 0)));
      }
      if (isValidDateISO(req.body?.expiryDate)) {
        updates.expiryDate = req.body.expiryDate;
      }
      const [updated] = await db.update(medicines).set(updates).where(eq(medicines.id, id)).returning();
      if (!updated) {
        res.status(404).json({ error: 'Medicine not found.' });
        return;
      }
      await logAdminAction(
        req.auth,
        'INVENTORY_UPDATED',
        'medicine',
        id,
        `${updated.name}: stock=${updated.stockQuantity}, expiry=${updated.expiryDate ?? 'n/a'}`,
      );
      emitSyncEvent('medicine_updated', { entityId: updated.id });
      res.json({ item: updated });
    } catch (error) {
      console.error('Admin inventory update failed:', error);
      res.status(500).json({ error: 'Unable to update inventory item.' });
    }
  });

  // Admin Orders
  app.get('/api/admin/orders', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const status = typeof req.query['status'] === 'string' ? req.query['status'] : 'ALL';
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
      const rows = await withDbRetry(() =>
        db
          .select({
            id: orders.id,
            orderCode: orders.orderCode,
            patientId: orders.patientId,
            customerName: users.name,
            customerEmail: users.email,
            customerPhone: users.phone,
            medicineId: orders.medicineId,
            prescriptionId: orders.prescriptionId,
            medicineName: orders.medicineName,
            quantity: orders.quantity,
            unitPrice: orders.unitPrice,
            totalAmount: orders.totalAmount,
            status: orders.status,
            pharmacyPartner: orders.pharmacyPartner,
            notes: orders.notes,
            createdAt: orders.createdAt,
            updatedAt: orders.updatedAt,
          })
          .from(orders)
          .innerJoin(users, eq(orders.patientId, users.id))
          .orderBy(desc(orders.createdAt)),
      );

      let filtered = rows;
      if (status && status !== 'ALL') filtered = filtered.filter((r) => r.status === status);
      if (q) {
        filtered = filtered.filter(
          (r) =>
            r.orderCode.toLowerCase().includes(q) ||
            r.customerName.toLowerCase().includes(q) ||
            r.customerEmail.toLowerCase().includes(q) ||
            r.medicineName.toLowerCase().includes(q),
        );
      }
      res.json({ orders: filtered });
    } catch (error) {
      console.error('Admin orders failed:', error);
      res.status(500).json({ error: 'Unable to load orders.' });
    }
  });

  app.patch('/api/admin/orders/:id', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const nextStatus = String(req.body?.status ?? '');
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid order ID.' });
        return;
      }
      if (!VALID_ORDER_STATUSES.includes(nextStatus as (typeof VALID_ORDER_STATUSES)[number])) {
        res.status(400).json({ error: 'Invalid order status.' });
        return;
      }
      const [updated] = await db
        .update(orders)
        .set({
          status: nextStatus,
          notes: typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 300) : undefined,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      await logAdminAction(req.auth, 'ORDER_STATUS_UPDATED', 'order', updated.orderCode, `Status -> ${nextStatus}`);
      emitSyncEvent('order_updated', { entityId: updated.id, patientId: updated.patientId, status: nextStatus });
      res.json({ order: updated });
    } catch (error) {
      console.error('Admin order status update failed:', error);
      res.status(500).json({ error: 'Unable to update order status.' });
    }
  });

  // Admin Prescriptions (pharmacist review & audit history)
  app.get('/api/admin/prescriptions', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const status = typeof req.query['status'] === 'string' ? req.query['status'] : 'ALL';
      const rows = await withDbRetry(() =>
        db
          .select({
            id: prescriptions.id,
            patientId: prescriptions.patientId,
            customerName: users.name,
            customerEmail: users.email,
            customerPhone: users.phone,
            medicineId: prescriptions.medicineId,
            medicineNameSnapshot: prescriptions.medicineNameSnapshot,
            fileName: prescriptions.fileName,
            fileMimeType: prescriptions.fileMimeType,
            fileSize: prescriptions.fileSize,
            fileDataUrl: prescriptions.fileDataUrl,
            fileUrl: prescriptions.fileUrl,
            ocrText: prescriptions.ocrText,
            status: prescriptions.status,
            doctorNotes: prescriptions.doctorNotes,
            issuedSummary: prescriptions.issuedSummary,
            reviewedAt: prescriptions.reviewedAt,
            createdAt: prescriptions.createdAt,
          })
          .from(prescriptions)
          .innerJoin(users, eq(prescriptions.patientId, users.id))
          .orderBy(desc(prescriptions.createdAt)),
      );

      const filtered = status && status !== 'ALL' ? rows.filter((r) => r.status === status) : rows;
      res.json({ prescriptions: filtered });
    } catch (error) {
      console.error('Admin prescriptions failed:', error);
      res.status(500).json({ error: 'Unable to load prescriptions.' });
    }
  });

  app.patch('/api/admin/prescriptions/:id', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const nextStatus = String(req.body?.status ?? '');
      const notes = typeof req.body?.doctorNotes === 'string' ? req.body.doctorNotes.trim().slice(0, 500) : '';
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid prescription ID.' });
        return;
      }
      if (!['APPROVED', 'REJECTED', 'PENDING'].includes(nextStatus)) {
        res.status(400).json({ error: 'Status must be APPROVED, REJECTED, or PENDING.' });
        return;
      }
      const [updated] = await db
        .update(prescriptions)
        .set({
          status: nextStatus,
          doctorNotes: notes || (nextStatus === 'APPROVED' ? 'Approved by MediBridge Pharmacist Admin' : 'Rejected by MediBridge Pharmacist Admin'),
          issuedSummary: nextStatus === 'APPROVED' ? 'Verified by Pharmacist Admin' : nextStatus === 'REJECTED' ? 'Rejected by Pharmacist Admin' : 'Awaiting review',
          reviewedAt: new Date(),
        })
        .where(eq(prescriptions.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Prescription not found.' });
        return;
      }
      await logAdminAction(
        req.auth,
        `RX_${nextStatus}`,
        'prescription',
        id,
        notes || `${updated.medicineNameSnapshot || updated.fileName} -> ${nextStatus}`,
      );
      emitSyncEvent('prescription_updated', { entityId: updated.id, patientId: updated.patientId, status: nextStatus });
      res.json({ prescription: updated });
    } catch (error) {
      console.error('Admin prescription review failed:', error);
      res.status(500).json({ error: 'Unable to update prescription status.' });
    }
  });

  // Admin Customers
  app.get('/api/admin/customers', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
      const [userRows, orderRows, rxRows] = await Promise.all([
        withDbRetry(() =>
          db
            .select({
              id: users.id,
              name: users.name,
              email: users.email,
              username: users.username,
              phone: users.phone,
              status: users.status,
              emailVerified: users.emailVerified,
              createdAt: users.createdAt,
              age: patientProfiles.age,
              bloodGroup: patientProfiles.bloodGroup,
            })
            .from(users)
            .leftJoin(patientProfiles, eq(users.id, patientProfiles.userId))
            .where(eq(users.role, 'PATIENT'))
            .orderBy(desc(users.createdAt)),
        ),
        withDbRetry(() => db.select().from(orders).orderBy(desc(orders.createdAt))),
        withDbRetry(() =>
          db.select({ id: prescriptions.id, patientId: prescriptions.patientId, status: prescriptions.status }).from(prescriptions),
        ),
      ]);

      let customers = userRows.map((u) => {
        const uOrders = orderRows.filter((o) => o.patientId === u.id);
        const uRx = rxRows.filter((r) => r.patientId === u.id);
        return {
          ...u,
          totalOrders: uOrders.length,
          prescriptionCount: uRx.length,
          orderHistory: uOrders.slice(0, 10),
        };
      });
      if (q) {
        customers = customers.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.email.toLowerCase().includes(q) ||
            (c.username || '').toLowerCase().includes(q) ||
            (c.phone || '').toLowerCase().includes(q),
        );
      }
      res.json({ customers });
    } catch (error) {
      console.error('Admin customers failed:', error);
      res.status(500).json({ error: 'Unable to load customers.' });
    }
  });

  app.patch('/api/admin/customers/:id', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const status = String(req.body?.status ?? '');
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid customer ID.' });
        return;
      }
      if (!['ACTIVE', 'SUSPENDED'].includes(status)) {
        res.status(400).json({ error: 'Status must be ACTIVE or SUSPENDED.' });
        return;
      }
      const [updated] = await db
        .update(users)
        .set({ status })
        .where(and(eq(users.id, id), eq(users.role, 'PATIENT')))
        .returning({ id: users.id, name: users.name, email: users.email, status: users.status });
      if (!updated) {
        res.status(404).json({ error: 'Customer not found.' });
        return;
      }
      await logAdminAction(req.auth, `CUSTOMER_${status}`, 'user', id, `${updated.email} -> ${status}`);
      emitSyncEvent('customer_updated', { entityId: id, patientId: id, status });
      res.json({ customer: updated });
    } catch (error) {
      console.error('Admin customer update failed:', error);
      res.status(500).json({ error: 'Unable to update customer status.' });
    }
  });

  // Admin Audit Logs
  app.get('/api/admin/audit-logs', ...adminGuard, async (_req: AuthRequest, res) => {
    try {
      const logs = await withDbRetry(() =>
        db
          .select()
          .from(adminAuditLogs)
          .orderBy(desc(adminAuditLogs.createdAt))
          .limit(100),
      );
      res.json({ logs });
    } catch (error) {
      console.error('Admin audit logs failed:', error);
      res.status(500).json({ error: 'Unable to load audit logs.' });
    }
  });

  // Admin Report Exports (CSV with formula-injection protection or structured JSON)
  app.get('/api/admin/reports/export', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      const type = String(req.query['type'] || 'inventory');
      const format = String(req.query['format'] || 'csv');

      if (type === 'orders') {
        const rows = await db
          .select({
            orderCode: orders.orderCode,
            customerName: users.name,
            customerEmail: users.email,
            medicineName: orders.medicineName,
            quantity: orders.quantity,
            status: orders.status,
            pharmacyPartner: orders.pharmacyPartner,
            createdAt: orders.createdAt,
          })
          .from(orders)
          .innerJoin(users, eq(orders.patientId, users.id))
          .orderBy(desc(orders.createdAt));

        if (format === 'json') {
          res.json({ type, generatedAt: new Date().toISOString(), rows });
          return;
        }
        const lines = [
          csvRow(['Order ID', 'Customer', 'Email', 'Medicine', 'Quantity', 'Status', 'Partner', 'Date']),
          ...rows.map((r) =>
            csvRow([r.orderCode, r.customerName, r.customerEmail, r.medicineName, r.quantity, r.status, r.pharmacyPartner, new Date(r.createdAt).toISOString()]),
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="medibridge-orders-${formatLocalDateISO()}.csv"`);
        res.send(lines.join('\n'));
        return;
      }

      if (type === 'customers') {
        const rows = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            phone: users.phone,
            status: users.status,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(eq(users.role, 'PATIENT'))
          .orderBy(desc(users.createdAt));

        if (format === 'json') {
          res.json({ type: 'customers', generatedAt: new Date().toISOString(), rows });
          return;
        }
        const lines = [
          csvRow(['ID', 'Name', 'Email', 'Phone', 'Status', 'Joined']),
          ...rows.map((u) =>
            csvRow([u.id, u.name, u.email, u.phone ?? '', u.status, new Date(u.createdAt).toISOString()]),
          ),
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="medibridge-customers-${formatLocalDateISO()}.csv"`);
        res.send(lines.join('\n'));
        return;
      }

      // Default: inventory (no manufacturer or Rx Required columns)
      const meds = await db.select().from(medicines).orderBy(medicines.name);
      if (format === 'json') {
        res.json({ type: 'inventory', generatedAt: new Date().toISOString(), rows: meds });
        return;
      }
      const lines = [
        csvRow(['ID', 'Name', 'Category', 'Dosage Form', 'Strength', 'Stock', 'Low Stock Threshold']),
        ...meds.map((m) =>
          csvRow([m.id, m.name, m.category, m.dosageForm, m.strength, m.stockQuantity ?? '', m.lowStockThreshold ?? '']),
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="medibridge-inventory-${formatLocalDateISO()}.csv"`);
      res.send(lines.join('\n'));
    } catch (error) {
      console.error('Admin export failed:', error);
      res.status(500).json({ error: 'Unable to export report.' });
    }
  });

  // Explicit admin-only endpoint to reset patient/user data while preserving admin accounts & medicine catalog
  app.post('/api/admin/reset-user-data', ...adminGuard, async (req: AuthRequest, res) => {
    try {
      if (String(req.body?.confirm ?? '') !== 'RESET_USER_DATA') {
        res.status(400).json({
          error: 'Explicit confirmation required. Pass { "confirm": "RESET_USER_DATA" }.',
        });
        return;
      }
      const summary = await runUserDataOnlyReset();
      await logAdminAction(
        req.auth,
        'RESET_USER_DATA',
        'system',
        'users',
        `Cleared non-admin user data; preserved ${summary.preserved.adminUsers} admin(s) and ${summary.preserved.medicines} medicine(s)`,
      );
      emitSyncEvent('customer_updated', { entityId: 'reset-user-data' });
      res.json({ ok: true, summary });
    } catch (error) {
      console.error('Admin user-only reset failed:', error);
      res.status(500).json({ error: 'Unable to reset user data.' });
    }
  });

  // Prevent unused import warning for ilike
  void ilike;

  // Serve Vite middlewares in dev, static dist in production
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MediBridge server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
