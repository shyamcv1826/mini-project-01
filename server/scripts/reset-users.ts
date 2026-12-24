import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';

/**
 * MediBridge User-Only Reset Script
 *
 * Clears all patient/user-scoped records so the application starts fresh for patients,
 * while strictly preserving:
 *   - All ADMIN accounts (role = 'ADMIN') and their profiles / password_history
 *   - Admin audit logs (admin_audit_logs)
 *   - Admin setup configuration (system_settings keys other than deleted patient revocations)
 *   - The medicine catalog (medicines)
 *
 * SAFETY GUARD (CLI only — never auto-run on server startup):
 *   ALLOW_USER_RESET=true npx tsx server/scripts/reset-users.ts
 */

export interface UserResetSummary {
  deleted: Array<{ table: string; count: number }>;
  filesRemoved: Record<string, number>;
  preserved: {
    adminUsers: number;
    medicines: number;
    adminAuditLogs: number;
  };
}

export async function runUserDataOnlyReset(): Promise<UserResetSummary> {
  const deleted: Array<{ table: string; count: number }> = [];
  let preserved = { adminUsers: 0, medicines: 0, adminAuditLogs: 0 };

  const tableExists = async (
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    tableName: string,
  ): Promise<boolean> => {
    const res = await tx.execute(sql`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = ${tableName}
      ) AS "exists"
    `);
    return Boolean((res.rows[0] as { exists?: boolean } | undefined)?.exists);
  };

  await db.transaction(async (tx) => {
    // Capture non-admin user IDs first so we only delete patient auth revocation markers
    const nonAdminRes = await tx.execute(sql`
      SELECT id FROM public.users WHERE role <> 'ADMIN'
    `);
    const nonAdminIds = (nonAdminRes.rows as Array<{ id: number }>).map((r) => Number(r.id));

    // Delete user-scoped tables in strict foreign-key order
    const userScopedTables = [
      'dose_logs',
      'stock_logs',
      'orders',
      'order_redirect_logs',
      'reminders',
      'health_records',
      'prescriptions',
      'saved_medicine_searches',
      'otp_challenges',
    ];

    for (const table of userScopedTables) {
      if (!(await tableExists(tx, table))) continue;
      const delRes = await tx.execute(sql.raw(`DELETE FROM public."${table}"`));
      deleted.push({
        table,
        count: typeof delRes.rowCount === 'number' ? delRes.rowCount : 0,
      });
    }

    // Delete password reset tokens & password history ONLY for non-admin accounts
    for (const table of ['password_reset_tokens', 'password_history']) {
      if (!(await tableExists(tx, table))) continue;
      const delRes = await tx.execute(
        sql.raw(
          `DELETE FROM public."${table}" WHERE user_id NOT IN (SELECT id FROM public.users WHERE role = 'ADMIN')`,
        ),
      );
      deleted.push({
        table,
        count: typeof delRes.rowCount === 'number' ? delRes.rowCount : 0,
      });
    }

    // Delete patient_profiles and doctor_profiles for non-admin accounts
    for (const table of ['patient_profiles', 'doctor_profiles']) {
      if (!(await tableExists(tx, table))) continue;
      const delRes = await tx.execute(
        sql.raw(
          `DELETE FROM public."${table}" WHERE user_id NOT IN (SELECT id FROM public.users WHERE role = 'ADMIN')`,
        ),
      );
      deleted.push({
        table,
        count: typeof delRes.rowCount === 'number' ? delRes.rowCount : 0,
      });
    }

    // Remove per-patient auth revocation markers from system_settings (never touch admin_setup_token_hash)
    if (nonAdminIds.length > 0 && (await tableExists(tx, 'system_settings'))) {
      const revokedKeys = nonAdminIds.map((id) => `auth_revoked_after:${id}`);
      const delSettings = await tx.execute(sql`
        DELETE FROM public.system_settings
        WHERE key = ANY(${sql.raw(`ARRAY[${revokedKeys.map((k) => `'${k.replace(/'/g, "''")}'`).join(',')}]::text[]`)})
      `);
      deleted.push({
        table: 'system_settings (patient revocations)',
        count: typeof delSettings.rowCount === 'number' ? delSettings.rowCount : 0,
      });
    }

    // Delete all non-admin users (ADMIN accounts stay untouched)
    const delUsers = await tx.execute(sql`
      DELETE FROM public.users WHERE role <> 'ADMIN'
    `);
    deleted.push({
      table: 'users (non-admin)',
      count: typeof delUsers.rowCount === 'number' ? delUsers.rowCount : 0,
    });

    // Safely reset sequences for cleared user-scoped tables (never lowering sequences that still have rows)
    const seqTables = [
      'dose_logs',
      'stock_logs',
      'orders',
      'order_redirect_logs',
      'reminders',
      'health_records',
      'prescriptions',
      'saved_medicine_searches',
      'otp_challenges',
      'patient_profiles',
      'doctor_profiles',
    ];
    for (const table of seqTables) {
      if (!(await tableExists(tx, table))) continue;
      await tx.execute(
        sql.raw(`
          DO $$
          DECLARE
            seq_name text;
            max_id bigint;
            has_rows boolean;
          BEGIN
            seq_name := pg_get_serial_sequence('public."${table}"', 'id');
            IF seq_name IS NOT NULL THEN
              SELECT COALESCE(MAX(id), 1), COUNT(*) > 0 INTO max_id, has_rows FROM public."${table}";
              PERFORM setval(seq_name, max_id, has_rows);
            END IF;
          END $$;
        `),
      );
    }

    // Advance users sequence safely past any remaining ADMIN id
    await tx.execute(
      sql.raw(`
        DO $$
        DECLARE
          seq_name text;
          max_id bigint;
          has_rows boolean;
        BEGIN
          seq_name := pg_get_serial_sequence('public."users"', 'id');
          IF seq_name IS NOT NULL THEN
            SELECT COALESCE(MAX(id), 1), COUNT(*) > 0 INTO max_id, has_rows FROM public."users";
            PERFORM setval(seq_name, max_id, has_rows);
          END IF;
        END $$;
      `),
    );

    // Record preserved counts sequentially on the transaction client
    const adminsRes = await tx.execute(sql`SELECT COUNT(*)::int AS cnt FROM public.users WHERE role = 'ADMIN'`);
    const medsRes = await tx.execute(sql`SELECT COUNT(*)::int AS cnt FROM public.medicines`);
    const auditsRes = (await tableExists(tx, 'admin_audit_logs'))
      ? await tx.execute(sql`SELECT COUNT(*)::int AS cnt FROM public.admin_audit_logs`)
      : { rows: [{ cnt: 0 }] };

    preserved = {
      adminUsers: Number((adminsRes.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0),
      medicines: Number((medsRes.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0),
      adminAuditLogs: Number((auditsRes.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0),
    };
  });

  // Remove uploaded patient prescription & health-record files on disk (keep directories & medicine photos intact)
  const filesRemoved: Record<string, number> = {};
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
    filesRemoved[path.relative(process.cwd(), dir)] = removed;
  }

  return { deleted, filesRemoved, preserved };
}

async function main() {
  if (process.env['ALLOW_USER_RESET'] !== 'true') {
    console.error(
      'Refusing to reset patient/user data without ALLOW_USER_RESET=true.\n' +
        'Run: ALLOW_USER_RESET=true npx tsx server/scripts/reset-users.ts',
    );
    process.exit(1);
  }

  console.log('Starting MediBridge user-only reset (preserving ADMIN accounts & medicine catalog)...');
  const summary = await runUserDataOnlyReset();

  console.log('\nDeleted user-scoped rows:');
  for (const item of summary.deleted) {
    console.log(`  - ${item.table}: ${item.count}`);
  }
  for (const [dir, count] of Object.entries(summary.filesRemoved)) {
    console.log(`  - ${dir}: ${count} file(s) deleted`);
  }

  console.log('\nPreserved records:');
  console.log(`  - admin users (role='ADMIN'): ${summary.preserved.adminUsers}`);
  console.log(`  - medicine catalog rows: ${summary.preserved.medicines}`);
  console.log(`  - admin_audit_logs: ${summary.preserved.adminAuditLogs}`);
  console.log('\nUser-only reset complete.');
  process.exit(0);
}

// Run only when invoked directly from CLI (never when imported by server.ts)
const invokedDirectly =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (invokedDirectly) {
  main().catch((err) => {
    console.error('User-only reset failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
