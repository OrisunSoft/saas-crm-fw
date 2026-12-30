import { NextFunction, Response } from 'express';
import { execSql } from '../config/db.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { recordAudit } from '../utils/audit.js';
import { getLocalBusinessDate } from '../utils/time.js';

const VERBS: Record<string, string> = {
  POST: 'CREATE',
  PUT: 'UPDATE',
  PATCH: 'UPDATE',
  DELETE: 'DELETE',
};
// These run by themselves or change nothing that matters in a log.
const NOT_LOGGED = /\/(heartbeat|notifications)|^\/api\/(auth|chat)/;

/** Counts each client's reads and writes, and logs changes that no route logged itself. */
export function trackActivity(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  res.on('finish', () => {
    if (!req.tenant || !req.user || res.statusCode >= 400) return;
    const verb = VERBS[req.method];

    // shortcut: one small write per request, collect counts in memory if traffic gets heavy
    execSql(
      `INSERT INTO tenant_usage (tenant_id, usage_date, read_count, write_count)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         read_count = read_count + VALUES(read_count),
         write_count = write_count + VALUES(write_count)`,
      [
        req.tenant.tenantId,
        getLocalBusinessDate(new Date(), req.tenant.timezone),
        verb ? 0 : 1,
        verb ? 1 : 0,
      ]
    ).catch((err) => console.error('Usage count error:', err));

    const url = req.originalUrl.split('?')[0];
    if (!verb || res.locals.audited || NOT_LOGGED.test(url)) return;

    const parts = url.replace(/^\/api\//, '').split('/');
    const names = parts.filter((part) => !/^\d+$/.test(part));
    const id = parts.find((part) => /^\d+$/.test(part));
    // The request body is left out because it can hold private details.
    void recordAudit({
      tenantId: req.tenant.tenantId,
      userId: req.user.id,
      moduleCode: names[0],
      action: [...names, verb].join('_').replace(/-/g, '_').toUpperCase(),
      entityType: names.join('/'),
      entityId: id ? Number(id) : null,
      req,
    });
  });
  next();
}
