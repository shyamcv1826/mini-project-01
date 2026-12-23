import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';

/**
 * MediBridge Fresh Reset Script
 * Wipes all patient accounts, admin accounts, login history/audit logs, sessions, tokens,
 * medications/reminders, alarms, prescriptions, health records, adherence/dose logs,
 * stock logs, saved searches, and orders while keeping all database table schemas intact.
 *
 * SAFETY GUARD:
 *   ALLOW_FRESH_RESET=true npx tsx server/scripts/reset-fresh.ts
 * Optional flag:
 *   ALLOW_FRESH_RESET=true npx tsx server/scripts/reset-fresh.ts --delete-firebase-users
 *   ALLOW_FRESH_RESET=true npx tsx server/scripts/reset-fresh.ts --wipe-catalog
 */

async function main() {
  if (process.env['ALLOW_FRESH_RESET'] !== 'true') {
    console.error(
      'Refusing to reset MediBridge data without ALLOW_FRESH_RESET=true.\n' +
        'Run: ALLOW_FRESH_RESET=true npx tsx server/scripts/reset-fresh.ts',
    );
    process.exit(1);
  }

  const args = new Set(process.argv.slice(2));
  const deleteFirebaseUsers = args.has('--delete-firebase-users');
  const wipeCatalog = args.has('--wipe-catalog');

  const tablesInFkOrder = [
    'dose_logs',
    'stock_logs',
    'orders',
    'order_redirect_logs',
    'reminders',
    'health_records',
    'prescriptions',
    'saved_medicine_searches',
    'password_reset_tokens',
    'password_history',
    'otp_challenges',
    'admin_audit_logs',
    'patient_profiles',
    'doctor_profiles',
    'system_settings',
    'users',
  ];

  if (wipeCatalog) {
    tablesInFkOrder.push('medicines');
  }

  console.log('Starting MediBridge fresh reset (keeping table schemas intact)...');

  const cleared: Array<{ table: string; deleted: number }> = [];

  await db.transaction(async (tx) => {
    for (const table of tablesInFkOrder) {
      const existsRes = await tx.execute(sql`
        SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = ${table}
        ) AS "exists"
      `);
      const existsRow = existsRes.rows[0] as { exists?: boolean } | undefined;
      if (!existsRow?.exists) {
        continue;
      }
      const delRes = await tx.execute(sql.raw(`DELETE FROM public."${table}"`));
      const rowCount = typeof delRes.rowCount === 'number' ? delRes.rowCount : 0;
      cleared.push({ table, deleted: rowCount });
    }
  });

  console.log('Database cleanup complete:');
  for (const row of cleared) {
    console.log(`  - ${row.table}: ${row.deleted} row(s) deleted`);
  }

  // Clear uploaded files on disk while keeping directories intact
  const uploadDirs = [
    path.resolve(process.cwd(), 'uploads', 'prescriptions'),
    path.resolve(process.cwd(), 'uploads', 'health-records'),
  ];
  for (const dir of uploadDirs) {
    if (!fs.existsSync(dir)) continue;
    let removed = 0;
    for (const entry of fs.readdirSync(dir)) {
      const fullPath = path.join(dir, entry);
      if (fs.statSync(fullPath).isFile()) {
        fs.unlinkSync(fullPath);
        removed += 1;
      }
    }
    console.log(`  - ${path.relative(process.cwd(), dir)}: ${removed} file(s) deleted`);
  }

  if (deleteFirebaseUsers) {
    try {
      const { adminAuth } = await import('../../src/lib/firebase-admin.ts');
      let nextPageToken: string | undefined;
      let totalDeleted = 0;
      do {
        const list = await adminAuth.listUsers(1000, nextPageToken);
        const uids = list.users.map((u) => u.uid);
        if (uids.length > 0) {
          const result = await adminAuth.deleteUsers(uids);
          totalDeleted += result.successCount;
          if (result.failureCount > 0) {
            console.warn(`  - Firebase Auth: ${result.failureCount} deletion(s) failed`);
          }
        }
        nextPageToken = list.pageToken;
      } while (nextPageToken);
      console.log(`  - Firebase Auth: ${totalDeleted} user(s) deleted`);
    } catch (err) {
      console.warn(
        '  - Firebase Auth deletion skipped (check Admin SDK credentials):',
        err instanceof Error ? err.message : err,
      );
    }
  } else {
    console.log(
      '\nFirebase Auth note:\n' +
        '  Pass --delete-firebase-users to also delete Firebase Auth accounts via Admin SDK,\n' +
        '  or remove them in Firebase Console > Authentication > Users so emails can re-register fresh.',
    );
  }

  console.log(
    '\nClient cache note:\n' +
      '  Open the app with ?reset=1 or clear site storage (localStorage, sessionStorage, cookies, IndexedDB)\n' +
      '  so no cached session/history remains in the browser.',
  );
  console.log('\nFresh reset complete. MediBridge is ready for brand-new signups and Admin onboarding.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Fresh reset failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
