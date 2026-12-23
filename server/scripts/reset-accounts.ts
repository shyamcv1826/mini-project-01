import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { adminAuth } from '../../src/lib/firebase-admin.ts';

/**
 * Safely clears all MediBridge patient, doctor, admin, session, token,
 * reminder, prescription, and order data while keeping the PostgreSQL
 * schema, tables, indexes, and the seeded `medicines` catalog intact.
 *
 * Usage:
 *   ALLOW_DB_RESET=true npx tsx server/scripts/reset-accounts.ts
 *   ALLOW_DB_RESET=true npx tsx server/scripts/reset-accounts.ts --delete-firebase-users
 */

const TABLES_TO_CLEAR = [
  'dose_logs',
  'stock_logs',
  'order_redirect_logs',
  'orders',
  'reminders',
  'prescriptions',
  'saved_medicine_searches',
  'password_reset_tokens',
  'password_history',
  'otp_challenges',
  'patient_profiles',
  'doctor_profiles',
  'admin_audit_logs',
  'system_settings',
  'users',
] as const;

async function getRowCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const tableName of [...TABLES_TO_CLEAR, 'medicines']) {
    const result = await db.execute(
      sql.raw(`SELECT count(*)::int AS cnt FROM public."${tableName}"`),
    );
    const row = result.rows[0] as { cnt?: number } | undefined;
    counts[tableName] = Number(row?.cnt ?? 0);
  }
  return counts;
}

function clearPrescriptionUploads(): number {
  const baseDir = path.resolve(process.cwd(), 'uploads', 'prescriptions');
  if (!fs.existsSync(baseDir)) return 0;

  let removed = 0;
  for (const entry of fs.readdirSync(baseDir)) {
    const resolved = path.resolve(baseDir, entry);
    if (!resolved.startsWith(baseDir + path.sep)) continue;
    const stat = fs.statSync(resolved);
    if (stat.isFile()) {
      fs.unlinkSync(resolved);
      removed += 1;
    }
  }
  return removed;
}

async function deleteAllFirebaseAuthUsers(): Promise<{ attempted: boolean; deleted: number; error?: string }> {
  let deleted = 0;
  let nextPageToken: string | undefined;

  try {
    do {
      const page = await adminAuth.listUsers(1000, nextPageToken);
      const uids = page.users.map((u) => u.uid);
      if (uids.length > 0) {
        const res = await adminAuth.deleteUsers(uids);
        deleted += res.successCount;
        if (res.failureCount > 0) {
          console.warn(`[Firebase] Failed to delete ${res.failureCount} user(s).`);
        }
      }
      nextPageToken = page.pageToken;
    } while (nextPageToken);

    return { attempted: true, deleted };
  } catch (err) {
    return {
      attempted: true,
      deleted,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function main() {
  const allowReset = process.env['ALLOW_DB_RESET'] === 'true';
  const isProd = process.env['NODE_ENV'] === 'production';
  const shouldDeleteFirebase = process.argv.includes('--delete-firebase-users');

  if (!allowReset) {
    console.error(
      'Aborted: Set ALLOW_DB_RESET=true to confirm wiping all patient/admin account records.',
    );
    if (isProd) {
      console.error('Safety guard: NODE_ENV=production detected.');
    }
    process.exit(1);
  }

  console.log(`Starting MediBridge account reset (NODE_ENV=${process.env['NODE_ENV'] || 'development'})...`);
  const before = await getRowCounts();
  console.log('Before:', JSON.stringify(before));

  // Delete all user accounts and dependent records atomically in FK-safe order (works with least-privilege DB roles)
  await db.transaction(async (tx) => {
    for (const tableName of TABLES_TO_CLEAR) {
      await tx.execute(sql.raw(`DELETE FROM public."${tableName}"`));
    }
  });

  const removedFiles = clearPrescriptionUploads();
  console.log(`Removed ${removedFiles} uploaded prescription file(s).`);

  if (shouldDeleteFirebase) {
    const fbResult = await deleteAllFirebaseAuthUsers();
    if (fbResult.error) {
      console.warn(
        `[Firebase] Could not delete Auth users automatically (${fbResult.error}). Delete them in Firebase Console > Authentication > Users if needed.`,
      );
    } else {
      console.log(`[Firebase] Deleted ${fbResult.deleted} Firebase Auth user(s).`);
    }
  } else {
    console.log('[Firebase] Skipped Auth user deletion (pass --delete-firebase-users to also delete Firebase Auth users).');
  }

  const after = await getRowCounts();
  console.log('After:', JSON.stringify(after));
  console.log('Reset complete. Schema and seeded medicines catalog were preserved.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Account reset failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
