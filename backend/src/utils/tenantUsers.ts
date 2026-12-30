import { RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows } from '../config/db.js';

let migrated = false;

/**
 * Ensures `users` is tenant-isolated:
 * - Adds `tenant_id INT NULL` (NULL = Platform Super Admin)
 * - Backfills `tenant_id` from `memberships` for existing tenant users
 * - Replaces global `UNIQUE(email)` with `UNIQUE(tenant_id, email)` so each tenant
 *   can independently create admins & employees with any email without cross-tenant collisions.
 */
export async function ensureUserTenantIsolation(): Promise<void> {
  if (migrated) return;
  try {
    await execSql(`ALTER TABLE users ADD COLUMN IF NOT EXISTS tenant_id INT NULL`).catch(() => {});

    await execSql(
      `UPDATE users u
       JOIN (
         SELECT user_id, MIN(tenant_id) AS tid
         FROM memberships
         GROUP BY user_id
       ) m ON m.user_id = u.id
       SET u.tenant_id = m.tid
       WHERE u.is_platform_admin = FALSE AND u.tenant_id IS NULL`
    ).catch(() => {});

    const idxRows = await queryRows<RowDataPacket[]>(
      `SHOW INDEX FROM users WHERE Key_name = 'email'`
    ).catch(() => []);
    if (idxRows.length > 0) {
      await execSql(`ALTER TABLE users DROP INDEX email`).catch(() => {});
    }

    const uqRows = await queryRows<RowDataPacket[]>(
      `SHOW INDEX FROM users WHERE Key_name = 'uq_users_tenant_email'`
    ).catch(() => []);
    if (uqRows.length === 0) {
      await execSql(
        `ALTER TABLE users ADD UNIQUE KEY uq_users_tenant_email (tenant_id, email)`
      ).catch(() => {});
    }
    migrated = true;
  } catch {
    // Retry on next call if DB wasn't ready
  }
}
