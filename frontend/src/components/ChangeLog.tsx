import React from 'react';
import { t, tCode } from '../lib/i18n';

export interface AuditLog {
  id: number;
  created_at: string;
  business_name: string | null;
  full_name: string | null;
  role_name: string | null;
  email: string | null;
  action: string;
  entity_type: string;
  entity_id: number | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
}

const asText = (value: unknown) => {
  if (value === null || value === undefined || value === '') return t('empty');
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
};

function parseRecord(val: unknown): Record<string, unknown> | null {
  if (!val) return null;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
}

/** Shows what a change did, one line per field: old value, then new value. */
export function Changes({ log }: { log: AuditLog }) {
  const oldVals = parseRecord(log.old_values);
  const newVals = parseRecord(log.new_values);
  const names = [...new Set([...Object.keys(oldVals ?? {}), ...Object.keys(newVals ?? {})])];
  if (names.length === 0) return <>–</>;
  return (
    <details>
      <summary className="cursor-pointer">
        {t('Details')} ({names.length})
      </summary>
      <ul className="mt-1.5 space-y-1 break-words">
        {names.map((name) => (
          <li key={name}>
            <span className="text-slate-500">{tCode(name)}: </span>
            {oldVals && name in oldVals && (
              <span className="text-slate-500">{asText(oldVals[name])} → </span>
            )}
            <span className="font-medium">{asText(newVals?.[name])}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** What was done, and to which record. */
export function Action({ log }: { log: AuditLog }) {
  return (
    <>
      <p className="font-medium first-letter:uppercase">{log.action.replace(/_/g, ' ').toLowerCase()}</p>
      <p className="text-slate-500">
        {log.entity_type.replace(/_/g, ' ')} {log.entity_id && `#${log.entity_id}`}
      </p>
    </>
  );
}
