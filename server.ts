import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { db, withDbRetry } from './src/db/index.ts';
import {
  doseLogs,
  medicines,
  orderRedirectLogs,
  otpChallenges,
  patientProfiles,
  prescriptions,
  reminders,
  savedMedicineSearches,
  stockLogs,
  users,
} from './src/db/schema.ts';
import { SEED_MEDICINES } from './src/db/seedData.ts';
import { getDefaultDosageLimitForMedicine } from './src/lib/safety.ts';
import { matchMedicines, stripNoiseTokens } from './src/lib/medicineMatcher.ts';
import {
  getLocalMedicineImageForForm,
  isAllowedMedicineImageUrl,
  resolveMedicineImage,
} from './src/lib/medicineImages.ts';
import {
  hashSecret,
  signPhoneVerifyToken,
  signSessionToken,
  verifyPhoneVerifyToken,
  verifySecret,
} from './src/lib/session.ts';
import { isValidPharmacyUrl } from './src/lib/pharmacies.ts';
import {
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
      } catch (err) {
        seedPromise = null;
        console.error('Database seed failed:', err);
        throw err;
      }
    })();
  }
  return seedPromise;
}

async function fetchFullUser(userId: number) {
  const [userRow] = await withDbRetry(() =>
    db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        phone: users.phone,
        name: users.name,
        role: users.role,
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

  return { ...userRow, role: 'PATIENT' as const, patientProfile: patientProfile ?? null };
}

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
  app.use(express.json({ limit: '8mb' }));

  // Public health check (no DB probe on boot)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Dedicated patient-only app: catalog & saved searches endpoints below

  // Public symptom & medicine catalog search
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

  // Register via Email/Password
  app.post('/api/auth/register', async (req, res) => {
    try {
      await ensureSeeded();
      const body = req.body ?? {};
      const role = 'PATIENT' as const;
      const email = normalizeEmail(body.email);
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const phone = normalizePhone(body.phone);
      const password = typeof body.password === 'string' ? body.password : '';

      if (!name || name.length < 2) {
        res.status(400).json({ error: 'Please enter your full name.' });
        return;
      }
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }

      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (existing.length > 0) {
        res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
        return;
      }

      const uid = `local_${crypto.randomUUID()}`;
      const passwordHash = hashSecret(password);

      const [newUser] = await db
        .insert(users)
        .values({
          uid,
          email,
          phone: phone || null,
          passwordHash,
          name,
          role,
        })
        .returning({ id: users.id, uid: users.uid, email: users.email, role: users.role });

      const ageNum =
        body.age !== undefined && body.age !== '' && !Number.isNaN(Number(body.age))
          ? Math.max(0, Math.min(130, Math.floor(Number(body.age))))
          : null;
      const preferredLanguage = ['en', 'hi', 'kn'].includes(body.preferredLanguage) ? body.preferredLanguage : 'en';

      await db.insert(patientProfiles).values({
        userId: newUser.id,
        age: ageNum,
        bloodGroup: typeof body.bloodGroup === 'string' && body.bloodGroup.trim() ? body.bloodGroup.trim() : null,
        emergencyContact:
          typeof body.emergencyContact === 'string' && body.emergencyContact.trim()
            ? body.emergencyContact.trim()
            : null,
        allergies: typeof body.allergies === 'string' && body.allergies.trim() ? body.allergies.trim() : null,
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
      console.error('Registration failed:', error);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  // Login via Email/Password
  app.post('/api/auth/login', async (req, res) => {
    try {
      await ensureSeeded();
      const email = normalizeEmail(req.body?.email);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const [userRow] = await db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (!userRow || !userRow.passwordHash || !verifySecret(password, userRow.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const token = signSessionToken({
        userId: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        role: 'PATIENT',
      });

      const fullUser = await fetchFullUser(userRow.id);
      res.json({ token, user: fullUser });
    } catch (error) {
      console.error('Login failed:', error);
      res.status(500).json({ error: 'Sign in failed. Please try again.' });
    }
  });

  // Request Phone OTP (real Twilio SMS when configured, honest sandbox state otherwise)
  app.post('/api/auth/otp/request', async (req, res) => {
    try {
      const phone = normalizePhone(req.body?.phone);
      const role = 'PATIENT' as const;

      if (!phone || phone.length < 8) {
        res.status(400).json({ error: 'Enter a valid phone number including country code.' });
        return;
      }

      const code = String(crypto.randomInt(100000, 999999));
      const codeHash = hashSecret(code);
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      await withDbRetry(() =>
        db.insert(otpChallenges).values({
          phone,
          codeHash,
          role,
          expiresAt,
        }),
      );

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
          });
          if (smsRes.ok) {
            res.json({ sent: true, delivery: 'sms', message: 'Verification code sent via SMS.' });
            return;
          }
          const errBody = await smsRes.json().catch(() => ({})) as { code?: number; message?: string };
          const twilioCode = errBody.code;
          const isTrialRestriction = twilioCode === 572002 || twilioCode === 21608;
          if (isTrialRestriction) {
            console.warn(
              `Twilio trial restriction (${smsRes.status} ${twilioCode}): falling back to sandbox OTP for ${phone}.`,
            );
            res.json({
              sent: true,
              delivery: 'sandbox',
              sandboxCode: code,
              message:
                twilioCode === 572002
                  ? `Twilio trial account restriction: your sender number is not assigned to ${phone} as a verified recipient in the Twilio Console (or upgrade your Twilio account to send live SMS). Use the preview code below to verify your sign-in.`
                  : `Twilio trial account restriction: ${phone} is not yet verified in Twilio Console (or upgrade your Twilio account). Use the preview code below to verify your sign-in.`,
            });
            return;
          }
          console.error('Twilio SMS dispatch failed:', smsRes.status, twilioCode ?? '');
          const reason = twilioCode ? `Twilio error ${twilioCode}` : `HTTP ${smsRes.status}`;
          res.json({
            sent: true,
            delivery: 'sandbox',
            sandboxCode: code,
            message: `SMS delivery could not reach ${phone} (${reason}${errBody.message ? `: ${errBody.message}` : ''}). Use the preview code below to verify your sign-in.`,
          });
          return;
        } catch (smsErr) {
          console.error('Twilio network error:', smsErr);
          res.json({
            sent: true,
            delivery: 'sandbox',
            sandboxCode: code,
            message: `Could not reach SMS provider. Use the preview verification code below to verify your sign-in.`,
          });
          return;
        }
      }

      res.json({
        sent: true,
        delivery: 'sandbox',
        sandboxCode: code,
        message:
          'SMS gateway is not configured in this environment. Use the preview verification code below to test sign-in (configure TWILIO_* in .env for live SMS).',
      });
    } catch (error) {
      console.error('OTP request failed:', error);
      res.status(500).json({ error: 'Could not process OTP request.' });
    }
  });

  // Verify Phone OTP (matches exact normalized phone or last 10 digits; supports new-user onboarding)
  app.post('/api/auth/otp/verify', async (req, res) => {
    try {
      await ensureSeeded();
      const phone = normalizePhone(req.body?.phone);
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

      if (!phone || code.length !== 6) {
        res.status(400).json({ error: 'Enter your phone number and 6-digit verification code.' });
        return;
      }

      const [challenge] = await db
        .select()
        .from(otpChallenges)
        .where(and(eq(otpChallenges.phone, phone), eq(otpChallenges.consumed, false)))
        .orderBy(desc(otpChallenges.createdAt))
        .limit(1);

      if (!challenge || challenge.expiresAt.getTime() < Date.now()) {
        res.status(401).json({ error: 'Verification code expired or not found. Click Send OTP to request a new code.' });
        return;
      }

      if (challenge.attempts >= 5) {
        res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
        return;
      }

      if (!verifySecret(code, challenge.codeHash)) {
        await db
          .update(otpChallenges)
          .set({ attempts: challenge.attempts + 1 })
          .where(eq(otpChallenges.id, challenge.id));
        res.status(401).json({ error: 'Incorrect verification code. Please check the 6 digits and try again.' });
        return;
      }

      await db
        .update(otpChallenges)
        .set({ consumed: true })
        .where(eq(otpChallenges.id, challenge.id));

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

      const token = signSessionToken({
        userId: existingUser.id,
        uid: existingUser.uid,
        email: existingUser.email,
        role: 'PATIENT',
      });

      const fullUser = await fetchFullUser(existingUser.id);
      res.json({ needsOnboarding: false, token, user: fullUser });
    } catch (error) {
      console.error('OTP verify failed:', error);
      res.status(500).json({ error: 'Could not verify code.' });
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
        res.status(401).json({ error: 'Phone verification expired. Please request a new OTP.' });
        return;
      }

      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const email = normalizeEmail(body.email);
      const role = 'PATIENT' as const;

      if (!name || name.length < 2) {
        res.status(400).json({ error: 'Please enter your full name.' });
        return;
      }
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      const [existingEmail] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (existingEmail) {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in with Email & Password or Google.',
        });
        return;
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

      const ageNum =
        body.age !== undefined && body.age !== '' && !Number.isNaN(Number(body.age))
          ? Math.max(0, Math.min(130, Math.floor(Number(body.age))))
          : null;
      const preferredLanguage = ['en', 'hi', 'kn'].includes(body.preferredLanguage) ? body.preferredLanguage : 'en';

      await db.insert(patientProfiles).values({
        userId: newUser.id,
        age: ageNum,
        bloodGroup: typeof body.bloodGroup === 'string' && body.bloodGroup.trim() ? body.bloodGroup.trim() : null,
        emergencyContact:
          typeof body.emergencyContact === 'string' && body.emergencyContact.trim()
            ? body.emergencyContact.trim()
            : null,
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

      const fullUser = await fetchFullUser(req.auth.userId);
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
      const phone = normalizePhone(body.phone);
      const email = req.auth.email;

      if (!email) {
        res.status(400).json({ error: 'Signed-in Google account must provide an email.' });
        return;
      }

      // Check if an account with the same email already exists (link Firebase UID)
      const [existingByEmail] = await db
        .select()
        .from(users)
        .where(eq(users.email, email.toLowerCase()))
        .limit(1);

      if (existingByEmail) {
        await db
          .update(users)
          .set({ uid: req.auth.uid })
          .where(eq(users.id, existingByEmail.id));
        const fullUser = await fetchFullUser(existingByEmail.id);
        res.json({ user: fullUser });
        return;
      }

      const [created] = await db
        .insert(users)
        .values({
          uid: req.auth.uid,
          email: email.toLowerCase(),
          phone: phone || null,
          name,
          role,
        })
        .returning({ id: users.id });

      const ageNum =
        body.age !== undefined && body.age !== '' && !Number.isNaN(Number(body.age))
          ? Math.max(0, Math.min(130, Math.floor(Number(body.age))))
          : null;
      const preferredLanguage = ['en', 'hi', 'kn'].includes(body.preferredLanguage) ? body.preferredLanguage : 'en';

      await db.insert(patientProfiles).values({
        userId: created.id,
        age: ageNum,
        bloodGroup: typeof body.bloodGroup === 'string' && body.bloodGroup.trim() ? body.bloodGroup.trim() : null,
        emergencyContact:
          typeof body.emergencyContact === 'string' && body.emergencyContact.trim()
            ? body.emergencyContact.trim()
            : null,
        allergies: typeof body.allergies === 'string' && body.allergies.trim() ? body.allergies.trim() : null,
        preferredLanguage,
        dashboardTemplate: 'clinical',
      });

      const fullUser = await fetchFullUser(created.id);
      res.status(201).json({ user: fullUser });
    } catch (error) {
      console.error('Onboarding failed:', error);
      res.status(500).json({ error: 'Unable to finish profile setup.' });
    }
  });

  // Update patient profile (e.g. assign doctor, update allergies/emergency contact)
  app.patch('/api/patient/profile', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const userId = req.auth!.userId!;
      const body = req.body ?? {};
      const update: Partial<typeof patientProfiles.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (body.bloodGroup !== undefined) update.bloodGroup = String(body.bloodGroup || '').trim() || null;
      if (body.emergencyContact !== undefined) update.emergencyContact = String(body.emergencyContact || '').trim() || null;
      if (body.allergies !== undefined) update.allergies = String(body.allergies || '').trim() || null;
      if (body.age !== undefined) {
        update.age = body.age === '' || body.age === null ? null : Math.max(0, Math.min(130, Math.floor(Number(body.age))));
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

      // Allow updating display name and avatar data URL / https URL on users table
      const userUpdate: Partial<typeof users.$inferInsert> = {};
      if (typeof body.name === 'string' && body.name.trim().length >= 2) {
        userUpdate.name = body.name.trim().slice(0, 100);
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
        await db.update(users).set(userUpdate).where(eq(users.id, userId));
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
      res.json({ user: fullUser });
    } catch (error) {
      console.error('Profile update failed:', error);
      res.status(500).json({ error: 'Unable to update profile.' });
    }
  });

  // Safe password recovery guidance (does not leak whether an email exists)
  app.post('/api/auth/forgot-password', async (req, res) => {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    res.json({
      sent: true,
      message:
        'If an account matches that email, you can regain instant access using the Phone OTP tab or Google Sign-In. For security, email password-reset links are only issued when SMTP email delivery is enabled.',
    });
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
        .select()
        .from(doseLogs)
        .where(and(eq(doseLogs.patientId, patientId), eq(doseLogs.scheduledDate, dateParam)));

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
      const doseCount = Math.max(1, Math.min(20, Math.floor(Number(body.doseCount) || 1)));
      const totalQuantity = Math.max(1, Math.min(1000, Math.floor(Number(body.totalQuantity) || 30)));
      const currentStock =
        body.currentStock !== undefined
          ? Math.max(0, Math.min(1000, Math.floor(Number(body.currentStock))))
          : totalQuantity;
      const lowStockThreshold = Math.max(0, Math.min(200, Math.floor(Number(body.lowStockThreshold) ?? 5)));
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

      // Mandatory Prescription Gate enforced server-side for Rx medicines (strictly APPROVED / Verified only)
      if (isRxRequired) {
        if (!prescriptionId) {
          res.status(403).json({
            error: 'A verified prescription is required before scheduling this Rx medicine.',
          });
          return;
        }
        const [rx] = await db
          .select()
          .from(prescriptions)
          .where(and(eq(prescriptions.id, prescriptionId), eq(prescriptions.patientId, patientId)))
          .limit(1);

        if (!rx) {
          res.status(403).json({
            error: 'Selected prescription was not found on your account.',
          });
          return;
        }
        if (rx.status !== 'APPROVED') {
          res.status(403).json({
            error:
              rx.status === 'PENDING'
                ? 'This prescription is still pending verification. Verify it before scheduling this Rx medicine.'
                : 'This prescription was rejected. Please upload a clear, valid prescription.',
          });
          return;
        }
        if (!rxMatchesMedicine(rx, { medicineId, medicineName })) {
          res.status(403).json({
            error: 'The selected prescription does not match this Rx medicine.',
          });
          return;
        }
      }

      const [inserted] = await db
        .insert(reminders)
        .values({
          patientId,
          medicineId,
          prescriptionId,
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
      if (body.lowStockThreshold !== undefined) {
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

      res.json({
        doseLog: logRow,
        reminder: updatedReminder,
        lowStockAlert: updatedReminder.currentStock <= updatedReminder.lowStockThreshold,
      });
    } catch (error) {
      console.error('Failed to log dose:', error);
      res.status(500).json({ error: 'Unable to update dose status.' });
    }
  });

  // ==================== PRESCRIPTIONS ====================

  app.get('/api/prescriptions', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const rows = await db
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
        .orderBy(desc(prescriptions.createdAt));

      res.json({ prescriptions: rows });
    } catch (error) {
      console.error('Failed to fetch prescriptions:', error);
      res.status(500).json({ error: 'Unable to load prescriptions.' });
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
      const medicineNameSnapshot =
        typeof body.medicineNameSnapshot === 'string' ? body.medicineNameSnapshot.trim().slice(0, 120) : null;
      const doctorId = body.doctorId ? Number(body.doctorId) : null;

      if (!fileName || !ALLOWED_RX_MIMES.has(fileMimeType)) {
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

      const [profile] = await db
        .select({ assignedDoctorId: patientProfiles.assignedDoctorId })
        .from(patientProfiles)
        .where(eq(patientProfiles.userId, patientId))
        .limit(1);

      const resolvedDoctorId = doctorId ?? profile?.assignedDoctorId ?? null;

      // Fast server-side document verification (never auto-approves PDFs, blank, unclear, expired, or mismatched uploads)
      const verification = await verifyPrescriptionDocument(fileMimeType, fileDataUrl, medicineNameSnapshot);

      const [inserted] = await db
        .insert(prescriptions)
        .values({
          patientId,
          doctorId: resolvedDoctorId,
          medicineId,
          medicineNameSnapshot,
          fileName,
          fileMimeType,
          fileSize,
          fileDataUrl,
          status: verification.status,
          issuedSummary: verification.issuedSummary,
          doctorNotes: verification.doctorNotes,
          reviewedAt: verification.reviewedAt,
        })
        .returning();

      res.status(201).json({ prescription: inserted });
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
          reviewedAt: verification.reviewedAt,
        })
        .where(and(eq(prescriptions.id, id), eq(prescriptions.patientId, patientId)))
        .returning();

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
      res.json({ deleted: true, id });
    } catch (error) {
      console.error('Failed to delete prescription:', error);
      res.status(500).json({ error: 'Unable to delete prescription.' });
    }
  });

  // ==================== ORDER REDIRECT LOGS ====================

  app.get('/api/order-logs', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      const patientId = req.auth!.userId!;
      const rows = await db
        .select()
        .from(orderRedirectLogs)
        .where(eq(orderRedirectLogs.patientId, patientId))
        .orderBy(desc(orderRedirectLogs.clickedAt))
        .limit(50);

      res.json({ logs: rows });
    } catch (error) {
      console.error('Failed to load order logs:', error);
      res.status(500).json({ error: 'Unable to load order history.' });
    }
  });

  // Server-side order eligibility check (prevents stale/client-side Rx gate bypass)
  app.get('/api/orders/eligibility', requireAuth, requireRegistered, requireRole('PATIENT'), async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const patientId = req.auth!.userId!;
      const medicineId = req.query['medicineId'] ? Number(req.query['medicineId']) : null;
      const medicineName = typeof req.query['medicineName'] === 'string' ? req.query['medicineName'].trim() : '';
      const prescriptionId = req.query['prescriptionId'] ? Number(req.query['prescriptionId']) : null;

      const resolvedMed = await resolveMedicineForOrder(medicineId, medicineName);
      if (!resolvedMed || !resolvedMed.isRxRequired) {
        res.json({ eligible: true, isRxRequired: false, prescription: null, reason: null });
        return;
      }

      const patientRxRows = await db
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
        .orderBy(desc(prescriptions.createdAt));

      const matchingApproved = patientRxRows.find(
        (rx) =>
          rx.status === 'APPROVED' &&
          (!prescriptionId || rx.id === prescriptionId) &&
          rxMatchesMedicine(rx, { medicineId: resolvedMed.id, medicineName: resolvedMed.name }),
      );

      if (matchingApproved) {
        res.json({
          eligible: true,
          isRxRequired: true,
          prescription: {
            id: matchingApproved.id,
            fileName: matchingApproved.fileName,
            status: matchingApproved.status,
          },
          reason: null,
        });
        return;
      }

      const matchingPending = patientRxRows.find(
        (rx) =>
          rx.status === 'PENDING' &&
          rxMatchesMedicine(rx, { medicineId: resolvedMed.id, medicineName: resolvedMed.name }),
      );
      const matchingRejected = patientRxRows.find(
        (rx) =>
          rx.status === 'REJECTED' &&
          rxMatchesMedicine(rx, { medicineId: resolvedMed.id, medicineName: resolvedMed.name }),
      );

      res.json({
        eligible: false,
        isRxRequired: true,
        prescription: matchingPending
          ? { id: matchingPending.id, fileName: matchingPending.fileName, status: matchingPending.status }
          : matchingRejected
            ? { id: matchingRejected.id, fileName: matchingRejected.fileName, status: matchingRejected.status }
            : null,
        reason: matchingPending
          ? 'Your uploaded prescription is still Pending Verification. Ordering is locked until verified.'
          : matchingRejected
            ? matchingRejected.doctorNotes || 'Your prescription was rejected. Please upload a valid, clear prescription.'
            : `A verified prescription for ${resolvedMed.name} is required before ordering.`,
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

      // Mandatory server-side Rx verification gate for every order log
      const resolvedMed = await resolveMedicineForOrder(medicineId, medicineName);
      if (resolvedMed?.isRxRequired) {
        const patientRxRows = await db
          .select({
            id: prescriptions.id,
            patientId: prescriptions.patientId,
            medicineId: prescriptions.medicineId,
            medicineNameSnapshot: prescriptions.medicineNameSnapshot,
            status: prescriptions.status,
          })
          .from(prescriptions)
          .where(eq(prescriptions.patientId, patientId))
          .orderBy(desc(prescriptions.createdAt));

        const candidate = prescriptionId
          ? patientRxRows.find((rx) => rx.id === prescriptionId)
          : patientRxRows.find(
              (rx) =>
                rx.status === 'APPROVED' &&
                rxMatchesMedicine(rx, { medicineId: resolvedMed.id, medicineName: resolvedMed.name }),
            );

        if (!candidate) {
          const pendingMatch = patientRxRows.find(
            (rx) =>
              rx.status === 'PENDING' &&
              rxMatchesMedicine(rx, { medicineId: resolvedMed.id, medicineName: resolvedMed.name }),
          );
          res.status(403).json({
            error: pendingMatch
              ? `Ordering locked: your prescription for ${resolvedMed.name} is still Pending Verification.`
              : `Ordering locked: a verified prescription for ${resolvedMed.name} is required.`,
          });
          return;
        }

        if (candidate.status !== 'APPROVED') {
          res.status(403).json({
            error:
              candidate.status === 'PENDING'
                ? 'Ordering locked: this prescription is still Pending Verification.'
                : 'Ordering locked: this prescription was rejected. Please upload a valid, clear prescription.',
          });
          return;
        }

        if (!rxMatchesMedicine(candidate, { medicineId: resolvedMed.id, medicineName: resolvedMed.name })) {
          res.status(403).json({
            error: `Ordering locked: the attached prescription does not match ${resolvedMed.name}.`,
          });
          return;
        }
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

      res.status(201).json({ log: inserted });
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
