import { Request } from 'express';
import { execSql } from '../config/db.js';

export interface AuditEntry {
  tenantId: number | null;
  userId: number | null;
  moduleCode: string | null;
  action: string;
  entityType: string;
  entityId?: number | null;
  oldValues?: unknown;
  newValues?: unknown;
  req?: Request;
}

export function getClientIp(req?: Request): string | null {
  // Express reads X-Forwarded-For only when TRUST_PROXY allows it, because anyone can send one.
  return req?.ip?.slice(0, 45) ?? null;
}

/** Keeps only the fields that changed, so the log shows old and new side by side. */
export function changedFields(before: Record<string, unknown>, after: Record<string, unknown>) {
  const changed = Object.keys(after).filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key])
  );
  const pick = (from: Record<string, unknown>) =>
    Object.fromEntries(changed.map((key) => [key, from[key] ?? null]));
  return { oldValues: pick(before), newValues: pick(after) };
}

export async function recordAudit(entry: AuditEntry): Promise<void> {
  // Tells trackActivity that this request already has a log entry.
  if (entry.req?.res) entry.req.res.locals.audited = true;
  try {
    await execSql(
      `INSERT INTO audit_logs
       (tenant_id, user_id, module_code, action, entity_type, entity_id, old_values, new_values, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.tenantId,
        entry.userId,
        entry.moduleCode,
        entry.action,
        entry.entityType,
        entry.entityId ?? null,
        entry.oldValues !== undefined ? JSON.stringify(entry.oldValues) : null,
        entry.newValues !== undefined ? JSON.stringify(entry.newValues) : null,
        getClientIp(entry.req),
      ]
    );
  } catch (err) {
    console.error('Audit log error:', err);
  }
}
