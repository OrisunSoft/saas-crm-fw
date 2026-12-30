import { Router, Response } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { queryRows } from '../config/db.js';
import { requireAuth, requireTenant } from '../middleware/auth.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { buildEmployeeScopeFilter } from '../utils/scope.js';
import { getLocalBusinessDate } from '../utils/time.js';
import { getNvidiaAiConfig } from './superAdmin.routes.js';

const router = Router();
router.use(requireAuth, requireTenant);

export interface AiChartItem {
  label: string;
  value: number;
  color: string;
}

export interface AiChart {
  type: 'bar' | 'pie';
  title: string;
  unit?: string;
  data: AiChartItem[];
}

const askSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  language: z.string().trim().max(16).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(2000),
      })
    )
    .max(8)
    .optional(),
});

function detectReplyLanguage(text: string, hint?: string): 'en' | 'hi' | 'gu' | 'mr' {
  if (hint === 'gu' || hint === 'mr' || hint === 'hi' || hint === 'en') {
    return hint;
  }
  if (
    /[\u0A80-\u0AFF]/.test(text) ||
    /\b(gujarati|kem cho|ketla|ketli|ketlo|aaje|aajni|hajri|chhe|batavo|kaho|shu)\b/i.test(text)
  ) {
    return 'gu';
  }
  if (
    /\b(marathi|ahet|ahe|kiti|sanga|sang|majha|majhi|tumcha|kasa|kashi|kay|pagaar|hajeri)\b/i.test(text) ||
    /(मराठी|हजेरी|माझी|माझा|आजची|एकूण|आहे|आहेत|प्रलंबित|उशिरा|सांगा)/.test(text)
  ) {
    return 'mr';
  }
  if (
    /[\u0900-\u097F]/.test(text) ||
    /\b(hindi|kitne|kitna|kitni|batao|dikhao|kya|hai|hain|kaun|kaisa|aaj|mera|hamara|chhutti|vetan)\b/i.test(
      text
    )
  ) {
    return 'hi';
  }
  return 'en';
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'about', 'what', 'show', 'give', 'tell', 'status', 'report',
  'employee', 'employees', 'staff', 'lead', 'leads', 'company', 'companies', 'today', 'this',
  'month', 'week', 'from', 'that', 'have', 'how', 'many', 'much', 'all', 'are', 'is', 'was',
  'who', 'which', 'detail', 'details', 'summary', 'list', 'check', 'please', 'find', 'get',
  'mera', 'meri', 'mere', 'kya', 'hai', 'ka', 'ki', 'ke', 'batao', 'dikhao', 'majha', 'ahe',
]);

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h',
};
const DEVANAGARI_VOWELS: Record<string, string> = {
  अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au',
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  '्': '', 'ं': 'n', 'ः': '',
};
const GUJARATI_CONSONANTS: Record<string, string> = {
  ક: 'k', ખ: 'kh', ગ: 'g', ઘ: 'gh', ચ: 'ch', છ: 'chh', જ: 'j', ઝ: 'jh',
  ટ: 't', ઠ: 'th', ડ: 'd', ઢ: 'dh', ણ: 'n', ત: 't', થ: 'th', દ: 'd', ધ: 'dh', ન: 'n',
  પ: 'p', ફ: 'ph', બ: 'b', ભ: 'bh', મ: 'm', ય: 'y', ર: 'r', લ: 'l', ળ: 'l', વ: 'v',
  શ: 'sh', ષ: 'sh', સ: 's', હ: 'h',
};
const GUJARATI_VOWELS: Record<string, string> = {
  અ: 'a', આ: 'a', ઇ: 'i', ઈ: 'i', ઉ: 'u', ઊ: 'u', એ: 'e', ઐ: 'ai', ઓ: 'o', ઔ: 'au',
  'ા': 'a', 'િ': 'i', 'ી': 'i', 'ુ': 'u', 'ૂ': 'u', 'ે': 'e', 'ૈ': 'ai', 'ો': 'o', 'ૌ': 'au',
  '્': '', 'ં': 'n', 'ઃ': '',
};

function indicToLatin(word: string): string {
  const isDeva = /[\u0900-\u097F]/.test(word);
  const isGuj = /[\u0A80-\u0AFF]/.test(word);
  if (!isDeva && !isGuj) return word;
  const cons = isDeva ? DEVANAGARI_CONSONANTS : GUJARATI_CONSONANTS;
  const vows = isDeva ? DEVANAGARI_VOWELS : GUJARATI_VOWELS;
  let out = '';
  const chars = Array.from(word);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (cons[ch]) {
      out += cons[ch];
      // Add implicit 'a' only if next char is another consonant (not a vowel sign/halant)
      if (next && vows[next] === undefined && next !== '्' && next !== '્') {
        out += 'a';
      }
    } else if (vows[ch] !== undefined) {
      out += vows[ch];
    }
  }
  return out;
}

function phoneticSkeleton(word: string): string {
  const latin = indicToLatin(word.toLowerCase());
  return latin
    .replace(/[^a-z0-9]/g, '')
    .replace(/(kh|gh|chh|ch|jh|th|dh|ph|bh|sh)/g, (m) => m[0])
    .replace(/w/g, 'v')
    .replace(/[aeiou]/g, '')
    .replace(/(.)\1+/g, '$1');
}

function extractSearchTokens(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  const expanded: string[] = [];
  for (const w of words) {
    expanded.push(w);
    const latin = indicToLatin(w);
    if (latin && latin !== w && latin.length >= 3) {
      expanded.push(latin);
    }
  }
  return Array.from(new Set(expanded)).slice(0, 8);
}

const CHART_COLORS = [
  '#10b981', // emerald
  '#3b82f6', // blue
  '#f59e0b', // amber
  '#8b5cf6', // violet
  '#ef4444', // red
  '#06b6d4', // cyan
  '#ec4899', // pink
  '#64748b', // slate
];

interface EmployeeReportItem {
  id: number;
  employeeCode: string;
  fullName: string;
  department: string;
  designation: string;
  branch: string;
  shift: string;
  employmentType: string;
  employmentStatus: string;
  todayStatus: string;
  isLateToday: boolean;
  last30Days: {
    present: number;
    halfDay: number;
    late: number;
    absent: number;
    leave: number;
    totalWorkingHours: number;
  };
  pendingLeaves: number;
}

interface LeadDetailItem {
  id: number;
  companyName: string;
  contactPerson: string;
  status: string;
  priority: string;
  estimatedValue: number;
  source: string;
  serviceInterested: string;
  nextFollowup: string | null;
  assignedTo: string;
}

interface RagContext {
  scopeSummary: string;
  employees?: {
    total: number;
    active: number;
    byDepartment: Array<{ department: string; count: number }>;
    sampleNames: string[];
    matchedReports: EmployeeReportItem[];
  };
  attendance?: {
    todayDate: string;
    todayCounts: Record<string, number>;
    lateToday: number;
    last7Days: Array<{ date: string; present: number; absentOrLeave: number; late: number }>;
    pendingLeaves: number;
  };
  crm?: {
    leadsByStatus: Array<{ status: string; count: number; value: number }>;
    matchedLeads: LeadDetailItem[];
    recentLeads: LeadDetailItem[];
    dealsByStage: Array<{ stage: string; count: number; value: number }>;
    invoicesSummary?: {
      totalBilled: number;
      totalPaid: number;
      totalDue: number;
      unpaidCount: number;
    };
    ticketsByStatus: Array<{ status: string; count: number }>;
  };
}

async function buildRbacRagContext(req: AuthenticatedRequest, question: string): Promise<RagContext> {
  const t = req.tenant!;
  const u = req.user!;
  const hasModule = (m: string) => t.enabledModules.includes(m);
  const hasPerm = (p: string) => t.permissions.includes(p);
  const empScope = buildEmployeeScopeFilter(t, 'e');
  const tokens = extractSearchTokens(question);
  const todayDate = getLocalBusinessDate(new Date(), t.timezone);

  const ctx: RagContext = {
    scopeSummary: `Business: ${t.tenantName} | Role: ${t.roleName}${t.isOwner ? ' (Owner)' : ''} | DataScope: ${t.dataScope} | EnabledModules: ${t.enabledModules.join(', ')}`,
  };

  // 1. Employee Directory & Specific Employee Reports (only if employee or attendance module is enabled)
  if (hasModule('employee') || hasModule('attendance')) {
    const [empStats] = await queryRows<RowDataPacket[]>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN e.employment_status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_count
       FROM employees e
       WHERE e.tenant_id = ? AND ${empScope.clause}`,
      [t.tenantId, ...empScope.params]
    );

    const deptRows = await queryRows<RowDataPacket[]>(
      `SELECT COALESCE(d.department_name, 'Unassigned') AS department, COUNT(*) AS cnt
       FROM employees e
       LEFT JOIN departments d ON d.tenant_id = e.tenant_id AND d.id = e.department_id
       WHERE e.tenant_id = ? AND e.employment_status = 'ACTIVE' AND ${empScope.clause}
       GROUP BY COALESCE(d.department_name, 'Unassigned')
       ORDER BY cnt DESC
       LIMIT 8`,
      [t.tenantId, ...empScope.params]
    );

    const sampleRows =
      t.dataScope === 'SELF'
        ? []
        : await queryRows<RowDataPacket[]>(
            `SELECT e.full_name, e.employee_code
             FROM employees e
             WHERE e.tenant_id = ? AND e.employment_status = 'ACTIVE' AND ${empScope.clause}
             ORDER BY e.id DESC
             LIMIT 10`,
            [t.tenantId, ...empScope.params]
          );

    // Search specific employees mentioned in question (with phonetic Indic/Latin matching)
    let matchedEmpRows: RowDataPacket[] = [];
    if (tokens.length > 0) {
      const tokenSkeletons = tokens.map(phoneticSkeleton).filter((s) => s.length >= 2);
      const allInScope = await queryRows<RowDataPacket[]>(
        `SELECT e.id, e.employee_code, e.full_name, e.employment_type, e.employment_status,
                COALESCE(d.department_name, 'Unassigned') AS department_name,
                COALESCE(des.designation_name, 'Staff') AS designation_name,
                COALESCE(b.branch_name, 'Head Office') AS branch_name,
                COALESCE(s.shift_name, 'Default') AS shift_name
         FROM employees e
         LEFT JOIN departments d ON d.tenant_id = e.tenant_id AND d.id = e.department_id
         LEFT JOIN designations des ON des.tenant_id = e.tenant_id AND des.id = e.designation_id
         LEFT JOIN branches b ON b.tenant_id = e.tenant_id AND b.id = e.branch_id
         LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
         WHERE e.tenant_id = ? AND ${empScope.clause}
         ORDER BY e.id DESC
         LIMIT 300`,
        [t.tenantId, ...empScope.params]
      );

      const scored = allInScope
        .map((emp) => {
          const nameLower = String(emp.full_name || '').toLowerCase();
          const codeLower = String(emp.employee_code || '').toLowerCase();
          const nameParts = nameLower.split(/\s+/).filter(Boolean);
          const nameSkeletons = nameParts.map(phoneticSkeleton);
          let score = 0;
          for (const tok of tokens) {
            if (nameLower.includes(tok) || codeLower.includes(tok)) score += 3;
          }
          for (const tSkel of tokenSkeletons) {
            if (nameSkeletons.some((nSkel) => nSkel === tSkel || (tSkel.length >= 3 && nSkel.includes(tSkel)))) {
              score += 2;
            }
          }
          return { emp, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      matchedEmpRows = scored.map((x) => x.emp);
    } else if (t.dataScope === 'SELF' && t.employeeId) {
      matchedEmpRows = await queryRows<RowDataPacket[]>(
        `SELECT e.id, e.employee_code, e.full_name, e.employment_type, e.employment_status,
                COALESCE(d.department_name, 'Unassigned') AS department_name,
                COALESCE(des.designation_name, 'Staff') AS designation_name,
                COALESCE(b.branch_name, 'Head Office') AS branch_name,
                COALESCE(s.shift_name, 'Default') AS shift_name
         FROM employees e
         LEFT JOIN departments d ON d.tenant_id = e.tenant_id AND d.id = e.department_id
         LEFT JOIN designations des ON des.tenant_id = e.tenant_id AND des.id = e.designation_id
         LEFT JOIN branches b ON b.tenant_id = e.tenant_id AND b.id = e.branch_id
         LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
         WHERE e.tenant_id = ? AND e.id = ?
         LIMIT 1`,
        [t.tenantId, t.employeeId]
      );
    }

    const matchedReports: EmployeeReportItem[] = [];
    for (const emp of matchedEmpRows) {
      let todayStatus = 'NOT_MARKED';
      let isLateToday = false;
      let present = 0;
      let halfDay = 0;
      let late = 0;
      let absent = 0;
      let leave = 0;
      let totalWorkingHours = 0;
      let pendingLeaves = 0;

      if (hasModule('attendance') && (hasPerm('attendance.view') || hasPerm('attendance.checkin'))) {
        const [todayRow] = await queryRows<RowDataPacket[]>(
          `SELECT attendance_status, is_late FROM attendance_days
           WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ?
           LIMIT 1`,
          [t.tenantId, emp.id, todayDate]
        );
        if (todayRow) {
          todayStatus = String(todayRow.attendance_status);
          isLateToday = Boolean(todayRow.is_late);
        }

        const [agg30] = await queryRows<RowDataPacket[]>(
          `SELECT
             SUM(CASE WHEN attendance_status = 'PRESENT' THEN 1 ELSE 0 END) AS present_cnt,
             SUM(CASE WHEN attendance_status = 'HALF_DAY' THEN 1 ELSE 0 END) AS half_cnt,
             SUM(CASE WHEN is_late = 1 THEN 1 ELSE 0 END) AS late_cnt,
             SUM(CASE WHEN attendance_status = 'ABSENT' THEN 1 ELSE 0 END) AS absent_cnt,
             SUM(CASE WHEN attendance_status = 'LEAVE' THEN 1 ELSE 0 END) AS leave_cnt,
             COALESCE(SUM(working_hours), 0) AS hrs
           FROM attendance_days
           WHERE tenant_id = ? AND employee_id = ?
             AND attendance_date >= DATE_SUB(?, INTERVAL 29 DAY) AND attendance_date <= ?`,
          [t.tenantId, emp.id, todayDate, todayDate]
        );
        present = Number(agg30?.present_cnt || 0);
        halfDay = Number(agg30?.half_cnt || 0);
        late = Number(agg30?.late_cnt || 0);
        absent = Number(agg30?.absent_cnt || 0);
        leave = Number(agg30?.leave_cnt || 0);
        totalWorkingHours = Math.round(Number(agg30?.hrs || 0) * 10) / 10;

        const [lv] = await queryRows<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM leave_requests
           WHERE tenant_id = ? AND employee_id = ? AND approval_status = 'PENDING'`,
          [t.tenantId, emp.id]
        );
        pendingLeaves = Number(lv?.cnt || 0);
      }

      matchedReports.push({
        id: Number(emp.id),
        employeeCode: String(emp.employee_code),
        fullName: String(emp.full_name),
        department: String(emp.department_name),
        designation: String(emp.designation_name),
        branch: String(emp.branch_name),
        shift: String(emp.shift_name),
        employmentType: String(emp.employment_type),
        employmentStatus: String(emp.employment_status),
        todayStatus,
        isLateToday,
        last30Days: { present, halfDay, late, absent, leave, totalWorkingHours },
        pendingLeaves,
      });
    }

    ctx.employees = {
      total: Number(empStats?.total || 0),
      active: Number(empStats?.active_count || 0),
      byDepartment: deptRows.map((r) => ({
        department: String(r.department),
        count: Number(r.cnt || 0),
      })),
      sampleNames: sampleRows.map((r) => `${String(r.full_name).trim()} (${r.employee_code})`),
      matchedReports,
    };
  }

  // 2. Attendance & Leaves (only if attendance module is enabled & user has attendance permission)
  if (hasModule('attendance') && (hasPerm('attendance.view') || hasPerm('attendance.checkin'))) {
    const todayRows = await queryRows<RowDataPacket[]>(
      `SELECT a.attendance_status, COUNT(*) AS cnt, SUM(CASE WHEN a.is_late = 1 THEN 1 ELSE 0 END) AS late_cnt
       FROM attendance_days a
       JOIN employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
       WHERE a.tenant_id = ? AND a.attendance_date = ? AND ${empScope.clause}
       GROUP BY a.attendance_status`,
      [t.tenantId, todayDate, ...empScope.params]
    );

    const todayCounts: Record<string, number> = {};
    let lateToday = 0;
    for (const r of todayRows) {
      todayCounts[String(r.attendance_status)] = Number(r.cnt || 0);
      lateToday += Number(r.late_cnt || 0);
    }

    const weekRows = await queryRows<RowDataPacket[]>(
      `SELECT DATE_FORMAT(a.attendance_date, '%m-%d') AS d_label,
              SUM(CASE WHEN a.attendance_status IN ('PRESENT', 'HALF_DAY') THEN 1 ELSE 0 END) AS present_cnt,
              SUM(CASE WHEN a.attendance_status IN ('ABSENT', 'LEAVE') THEN 1 ELSE 0 END) AS absent_cnt,
              SUM(CASE WHEN a.is_late = 1 THEN 1 ELSE 0 END) AS late_cnt
       FROM attendance_days a
       JOIN employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
       WHERE a.tenant_id = ? AND a.attendance_date >= DATE_SUB(?, INTERVAL 6 DAY) AND a.attendance_date <= ?
         AND ${empScope.clause}
       GROUP BY a.attendance_date
       ORDER BY a.attendance_date ASC`,
      [t.tenantId, todayDate, todayDate, ...empScope.params]
    );

    const [leaveRow] = await queryRows<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt
       FROM leave_requests lr
       JOIN employees e ON e.tenant_id = lr.tenant_id AND e.id = lr.employee_id
       WHERE lr.tenant_id = ? AND lr.approval_status = 'PENDING' AND ${empScope.clause}`,
      [t.tenantId, ...empScope.params]
    );

    ctx.attendance = {
      todayDate,
      todayCounts,
      lateToday,
      last7Days: weekRows.map((r) => ({
        date: String(r.d_label),
        present: Number(r.present_cnt || 0),
        absentOrLeave: Number(r.absent_cnt || 0),
        late: Number(r.late_cnt || 0),
      })),
      pendingLeaves: Number(leaveRow?.cnt || 0),
    };
  }

  // 3. CRM (only if crm module is enabled & user has crm.view)
  if (hasModule('crm') && hasPerm('crm.view')) {
    const isSelfScope = t.dataScope === 'SELF';
    const leadFilter = isSelfScope ? 'AND l.assigned_to = ?' : '';
    const leadParams = isSelfScope ? [t.tenantId, u.id] : [t.tenantId];

    const leadRows = await queryRows<RowDataPacket[]>(
      `SELECT l.status, COUNT(*) AS cnt, COALESCE(SUM(l.estimated_value), 0) AS val
       FROM crm_leads l
       WHERE l.tenant_id = ? ${leadFilter}
       GROUP BY l.status`,
      leadParams
    );

    const mapLead = (r: RowDataPacket): LeadDetailItem => ({
      id: Number(r.id),
      companyName: String(r.company_name || ''),
      contactPerson: String(r.contact_person || ''),
      status: String(r.status || ''),
      priority: String(r.priority || 'MEDIUM'),
      estimatedValue: Number(r.estimated_value || 0),
      source: String(r.source || ''),
      serviceInterested: String(r.service_interested || ''),
      nextFollowup: r.next_followup ? String(r.next_followup).slice(0, 10) : null,
      assignedTo: String(r.assigned_to_name || 'Unassigned'),
    });

    let matchedLeadRows: RowDataPacket[] = [];
    if (tokens.length > 0) {
      const likeConds = tokens
        .map(
          () =>
            `(LOWER(l.company_name) LIKE ? OR LOWER(COALESCE(l.contact_person, '')) LIKE ? OR LOWER(l.status) LIKE ? OR LOWER(COALESCE(l.service_interested, '')) LIKE ?)`
        )
        .join(' OR ');
      const likeParams = tokens.flatMap((tok) => [`%${tok}%`, `%${tok}%`, `%${tok}%`, `%${tok}%`]);
      matchedLeadRows = await queryRows<RowDataPacket[]>(
        `SELECT l.id, l.company_name, l.contact_person, l.status, l.priority, l.estimated_value,
                l.source, l.service_interested, l.next_followup, u.full_name AS assigned_to_name
         FROM crm_leads l
         LEFT JOIN users u ON u.id = l.assigned_to
         WHERE l.tenant_id = ? ${leadFilter} AND (${likeConds})
         ORDER BY l.updated_at DESC, l.id DESC
         LIMIT 10`,
        [...leadParams, ...likeParams]
      );
    }

    const recentLeadRows = await queryRows<RowDataPacket[]>(
      `SELECT l.id, l.company_name, l.contact_person, l.status, l.priority, l.estimated_value,
              l.source, l.service_interested, l.next_followup, u.full_name AS assigned_to_name
       FROM crm_leads l
       LEFT JOIN users u ON u.id = l.assigned_to
       WHERE l.tenant_id = ? ${leadFilter}
       ORDER BY l.updated_at DESC, l.id DESC
       LIMIT 12`,
      leadParams
    );

    const dealFilter = isSelfScope ? 'AND assigned_to = ?' : '';
    const dealRows = await queryRows<RowDataPacket[]>(
      `SELECT stage, COUNT(*) AS cnt, COALESCE(SUM(deal_value), 0) AS val
       FROM crm_deals
       WHERE tenant_id = ? ${dealFilter}
       GROUP BY stage`,
      leadParams
    );

    const ticketRows = await queryRows<RowDataPacket[]>(
      `SELECT status, COUNT(*) AS cnt
       FROM crm_support_tickets
       WHERE tenant_id = ? ${dealFilter}
       GROUP BY status`,
      leadParams
    );

    let invoicesSummary: NonNullable<RagContext['crm']>['invoicesSummary'] | undefined;
    if (hasPerm('crm.billing') || t.isOwner || t.dataScope === 'ALL') {
      const [inv] = await queryRows<RowDataPacket[]>(
        `SELECT COALESCE(SUM(total_amount), 0) AS total_billed,
                COALESCE(SUM(amount_paid), 0) AS total_paid,
                COALESCE(SUM(balance_due), 0) AS total_due,
                SUM(CASE WHEN balance_due > 0 AND status NOT IN ('PAID', 'CANCELLED') THEN 1 ELSE 0 END) AS unpaid_cnt
         FROM crm_invoices
         WHERE tenant_id = ? AND status != 'CANCELLED'`,
        [t.tenantId]
      );
      invoicesSummary = {
        totalBilled: Number(inv?.total_billed || 0),
        totalPaid: Number(inv?.total_paid || 0),
        totalDue: Number(inv?.total_due || 0),
        unpaidCount: Number(inv?.unpaid_cnt || 0),
      };
    }

    ctx.crm = {
      leadsByStatus: leadRows.map((r) => ({
        status: String(r.status),
        count: Number(r.cnt || 0),
        value: Number(r.val || 0),
      })),
      matchedLeads: matchedLeadRows.map(mapLead),
      recentLeads: recentLeadRows.map(mapLead),
      dealsByStage: dealRows.map((r) => ({
        stage: String(r.stage),
        count: Number(r.cnt || 0),
        value: Number(r.val || 0),
      })),
      invoicesSummary,
      ticketsByStatus: ticketRows.map((r) => ({
        status: String(r.status),
        count: Number(r.cnt || 0),
      })),
    };
  }

  return ctx;
}

function selectChartsForPrompt(question: string, ctx: RagContext): AiChart[] {
  const q = question.toLowerCase();
  const charts: AiChart[] = [];

  // If a specific employee matched, show their 30-day attendance breakdown chart first
  if (ctx.employees && ctx.employees.matchedReports.length === 1) {
    const emp = ctx.employees.matchedReports[0];
    const d = emp.last30Days;
    if (d.present + d.halfDay + d.late + d.absent + d.leave > 0) {
      charts.push({
        type: 'bar',
        title: `${emp.fullName} — Last 30 Days Attendance`,
        data: [
          { label: 'Present', value: d.present, color: '#10b981' },
          { label: 'Half Day', value: d.halfDay, color: '#06b6d4' },
          { label: 'Late', value: d.late, color: '#f59e0b' },
          { label: 'Leave', value: d.leave, color: '#3b82f6' },
          { label: 'Absent', value: d.absent, color: '#ef4444' },
        ].filter((x) => x.value > 0),
      });
      return charts;
    }
  }

  const asksAttendance =
    /attend|present|absent|late|leave|check.?in|હાજરી|રજા|અટેન્ડન્સ|उपस्थिति|छुट्टी|हजेरी|अटेंडेंस/.test(q);
  const asksCrmLeads =
    /lead|funnel|sales|crm|pipeline|deal|company|client|લીડ|સેલ્સ|ડીલ|लीड|बिक्री|डील/.test(q);
  const asksInvoice =
    /invoice|revenue|payment|billing|due|gst|બિલ|ચુકવણી|ઇન્વોઇસ|इनवॉइस|बिल/.test(q);
  const asksEmployee =
    /employee|staff|department|team|headcount|કર્મચારી|સ્ટાફ|कर्मचारी|स्टाफ/.test(q);

  if (asksCrmLeads && ctx.crm) {
    if (ctx.crm.leadsByStatus.length > 0) {
      charts.push({
        type: 'bar',
        title: 'CRM Leads by Stage',
        data: ctx.crm.leadsByStatus.map((l, idx) => ({
          label: l.status,
          value: l.count,
          color: CHART_COLORS[idx % CHART_COLORS.length],
        })),
      });
    }
    if (ctx.crm.dealsByStage.length > 0) {
      charts.push({
        type: 'pie',
        title: 'Deals Pipeline Count',
        data: ctx.crm.dealsByStage.map((d, idx) => ({
          label: d.stage,
          value: d.count,
          color: CHART_COLORS[idx % CHART_COLORS.length],
        })),
      });
    }
  }

  if (asksInvoice && ctx.crm?.invoicesSummary) {
    const inv = ctx.crm.invoicesSummary;
    charts.push({
      type: 'pie',
      title: 'Invoices: Paid vs Balance Due',
      unit: '₹',
      data: [
        { label: 'Paid', value: Math.round(inv.totalPaid), color: '#10b981' },
        { label: 'Balance Due', value: Math.round(inv.totalDue), color: '#f59e0b' },
      ],
    });
  }

  if (asksEmployee && ctx.employees && ctx.employees.byDepartment.length > 0) {
    charts.push({
      type: 'bar',
      title: 'Active Employees by Department',
      data: ctx.employees.byDepartment.map((d, idx) => ({
        label: d.department,
        value: d.count,
        color: CHART_COLORS[idx % CHART_COLORS.length],
      })),
    });
  }

  if ((asksAttendance || charts.length === 0) && ctx.attendance) {
    const entries = Object.entries(ctx.attendance.todayCounts);
    if (entries.length > 0) {
      charts.push({
        type: 'pie',
        title: `Today's Attendance (${ctx.attendance.todayDate})`,
        data: entries.map(([label, value], idx) => ({
          label,
          value,
          color: CHART_COLORS[idx % CHART_COLORS.length],
        })),
      });
    }
    if (ctx.attendance.last7Days.length > 0) {
      charts.push({
        type: 'bar',
        title: 'Last 7 Days Present Count',
        data: ctx.attendance.last7Days.map((d, idx) => ({
          label: d.date,
          value: d.present,
          color: CHART_COLORS[idx % CHART_COLORS.length],
        })),
      });
    }
  }

  return charts.slice(0, 2);
}

function localizeStatus(status: string, lang: 'en' | 'hi' | 'gu' | 'mr'): string {
  const s = status.toUpperCase();
  const map: Record<string, Record<'en' | 'hi' | 'gu' | 'mr', string>> = {
    PRESENT: { en: 'present', hi: 'उपस्थित', mr: 'उपस्थित', gu: 'હાજર' },
    HALF_DAY: { en: 'half day', hi: 'हाफ डे', mr: 'अर्धा दिवस', gu: 'હાફ ડે' },
    ABSENT: { en: 'absent', hi: 'अनुपस्थित', mr: 'गैरहजर', gu: 'ગેરહાજર' },
    LEAVE: { en: 'on leave', hi: 'छुट्टी पर', mr: 'रजेवर', gu: 'રજા પર' },
    NOT_MARKED: { en: 'not marked yet', hi: 'अभी दर्ज नहीं', mr: 'अजून नोंदवलेली नाही', gu: 'હજી નોંધાયેલ નથી' },
    HOLIDAY: { en: 'holiday', hi: 'छुट्टी', mr: 'सुट्टी', gu: 'રજા' },
    WEEK_OFF: { en: 'week off', hi: 'वीक ऑफ', mr: 'साप्ताहिक सुट्टी', gu: 'વીક ઓફ' },
  };
  return map[s]?.[lang] || status.toLowerCase().replace(/_/g, ' ');
}

function buildLocalFallbackReply(
  question: string,
  lang: 'en' | 'hi' | 'gu' | 'mr',
  ctx: RagContext
): string {
  const q = question.toLowerCase();

  // 1. Specific Employee Report(s) — warm, conversational, human-like tone
  if (ctx.employees && ctx.employees.matchedReports.length > 0) {
    const lines = ctx.employees.matchedReports.map((emp) => {
      const d = emp.last30Days;
      const todayLabel = localizeStatus(emp.todayStatus, lang);
      if (lang === 'hi') {
        const lateNote = emp.isLateToday ? ' और वे आज देरी से आए हैं' : '';
        return `यहाँ ${emp.fullName} की रिपोर्ट है। वे ${emp.branch} में ${emp.department} विभाग में ${emp.designation} के रूप में काम करते हैं। आज उनकी उपस्थिति ${todayLabel} है${lateNote}। पिछले 30 दिनों में वे ${d.present} दिन उपस्थित रहे, ${d.halfDay} दिन हाफ डे रहा, ${d.late} बार देरी से आए, और ${d.leave} दिन छुट्टी पर रहे। उन्होंने कुल ${d.totalWorkingHours} घंटे काम किया है और अभी ${emp.pendingLeaves} छुट्टी लंबित है।`;
      }
      if (lang === 'mr') {
        const lateNote = emp.isLateToday ? ' आणि ते आज उशिरा आले आहेत' : '';
        return `ही ${emp.fullName} यांची रिपोर्ट आहे. ते ${emp.branch} येथे ${emp.department} विभागात ${emp.designation} म्हणून काम करतात. आज त्यांची हजेरी ${todayLabel} आहे${lateNote}. मागील 30 दिवसांत ते ${d.present} दिवस उपस्थित होते, ${d.halfDay} अर्धे दिवस होते, ${d.late} वेळा उशिरा आले, आणि ${d.leave} दिवस रजेवर होते. त्यांनी एकूण ${d.totalWorkingHours} तास काम केले आहे आणि ${emp.pendingLeaves} रजा प्रलंबित आहेत.`;
      }
      if (lang === 'gu') {
        const lateNote = emp.isLateToday ? ' અને તેઓ આજે મોડા આવ્યા છે' : '';
        return `આ ${emp.fullName} નો રિપોર્ટ છે. તેઓ ${emp.branch} ખાતે ${emp.department} વિભાગમાં ${emp.designation} તરીકે કામ કરે છે. આજે તેમની હાજરી ${todayLabel} છે${lateNote}. છેલ્લા 30 દિવસમાં તેઓ ${d.present} દિવસ હાજર રહ્યા, ${d.halfDay} હાફ ડે રહ્યા, ${d.late} વખત મોડા આવ્યા, અને ${d.leave} દિવસ રજા પર રહ્યા. તેમણે કુલ ${d.totalWorkingHours} કલાક કામ કર્યું છે અને ${emp.pendingLeaves} રજા પેન્ડિંગ છે.`;
      }
      const lateNote = emp.isLateToday ? ' and arrived late today' : '';
      return `Here is ${emp.fullName}'s report. They work as ${emp.designation} in the ${emp.department} department at ${emp.branch} on the ${emp.shift}. Today their attendance is ${todayLabel}${lateNote}. Over the last 30 days, they were present for ${d.present} days, had ${d.halfDay} half days, came late ${d.late} times, took ${d.leave} leave days, and logged ${d.totalWorkingHours} working hours with ${emp.pendingLeaves} pending leave requests.`;
    });
    return lines.join('\n\n');
  }

  // 2. Specific Leads / Company Leads Status
  const asksLeads = /lead|funnel|sales|crm|pipeline|deal|company|client|लीड|સેલ્સ|लीड|बिक्री/.test(q);
  if (asksLeads && ctx.crm) {
    const leadsToShow =
      ctx.crm.matchedLeads.length > 0 ? ctx.crm.matchedLeads : ctx.crm.recentLeads.slice(0, 5);
    const totalLeads = ctx.crm.leadsByStatus.reduce((s, r) => s + r.count, 0);
    const totalLeadVal = ctx.crm.leadsByStatus.reduce((s, r) => s + r.value, 0);
    const stageSummary = ctx.crm.leadsByStatus
      .map((s) => `${s.status.toLowerCase().replace(/_/g, ' ')}: ${s.count}`)
      .join(', ');
    const leadDetails = leadsToShow
      .map(
        (l) =>
          `${l.companyName}${l.contactPerson ? ` (${l.contactPerson})` : ''} — ${l.status.toLowerCase().replace(/_/g, ' ')}, ₹${l.estimatedValue.toLocaleString('en-IN')}`
      )
      .join('. ');

    if (lang === 'hi') {
      return `आपकी कंपनी में कुल ${totalLeads} लीड्स हैं, जिनका कुल मूल्य ₹${totalLeadVal.toLocaleString('en-IN')} है। मुख्य लीड्स में शामिल हैं: ${leadDetails}।`;
    }
    if (lang === 'mr') {
      return `तुमच्या कंपनीत एकूण ${totalLeads} लीड्स आहेत, ज्यांचे एकूण मूल्य ₹${totalLeadVal.toLocaleString('en-IN')} आहे. महत्त्वाच्या लीड्स: ${leadDetails}.`;
    }
    if (lang === 'gu') {
      return `તમારી કંપનીમાં કુલ ${totalLeads} લીડ્સ છે, જેમનું કુલ મૂલ્ય ₹${totalLeadVal.toLocaleString('en-IN')} છે. મુખ્ય લીડ્સ: ${leadDetails}.`;
    }
    return `Your company currently has ${totalLeads} leads worth ₹${totalLeadVal.toLocaleString('en-IN')} in total (${stageSummary}). Key leads include: ${leadDetails}.`;
  }

  // 3. General scoped summary
  const parts: string[] = [];
  if (ctx.employees) {
    parts.push(
      lang === 'gu'
        ? `તમારા વિભાગમાં કુલ ${ctx.employees.total} કર્મચારીઓ છે, જેમાંથી ${ctx.employees.active} સક્રિય છે.`
        : lang === 'mr'
          ? `तुमच्या विभागात एकूण ${ctx.employees.total} कर्मचारी आहेत, त्यापैकी ${ctx.employees.active} सक्रिय आहेत.`
          : lang === 'hi'
            ? `आपके दायरे में कुल ${ctx.employees.total} कर्मचारी हैं, जिनमें से ${ctx.employees.active} सक्रिय हैं।`
            : `You have ${ctx.employees.total} employees in your scope, with ${ctx.employees.active} currently active.`
    );
  }
  if (ctx.attendance) {
    const present =
      (ctx.attendance.todayCounts['PRESENT'] || 0) + (ctx.attendance.todayCounts['HALF_DAY'] || 0);
    parts.push(
      lang === 'gu'
        ? `આજે ${ctx.attendance.todayDate} ના રોજ ${present} કર્મચારીઓ હાજર છે, ${ctx.attendance.lateToday} મોડા આવ્યા છે, અને ${ctx.attendance.pendingLeaves} રજાની અરજી પેન્ડિંગ છે.`
        : lang === 'mr'
          ? `आज ${ctx.attendance.todayDate} रोजी ${present} कर्मचारी उपस्थित आहेत, ${ctx.attendance.lateToday} उशिरा आले आहेत, आणि ${ctx.attendance.pendingLeaves} रजा अर्ज प्रलंबित आहेत.`
          : lang === 'hi'
            ? `आज ${ctx.attendance.todayDate} को ${present} कर्मचारी उपस्थित हैं, ${ctx.attendance.lateToday} देरी से आए हैं, और ${ctx.attendance.pendingLeaves} छुट्टी के आवेदन लंबित हैं।`
            : `Today on ${ctx.attendance.todayDate}, ${present} employees are present, ${ctx.attendance.lateToday} arrived late, and ${ctx.attendance.pendingLeaves} leave requests are pending.`
    );
  }
  if (ctx.crm) {
    const totalLeads = ctx.crm.leadsByStatus.reduce((s, r) => s + r.count, 0);
    const totalDeals = ctx.crm.dealsByStage.reduce((s, r) => s + r.count, 0);
    const invTxt = ctx.crm.invoicesSummary
      ? ` Invoices billed ₹${ctx.crm.invoicesSummary.totalBilled.toLocaleString('en-IN')}, due ₹${ctx.crm.invoicesSummary.totalDue.toLocaleString('en-IN')}.`
      : '';
    parts.push(
      lang === 'gu'
        ? `સેલ્સમાં ${totalLeads} લીડ્સ અને ${totalDeals} ડીલ્સ છે.` +
            (ctx.crm.invoicesSummary
              ? ` કુલ બિલ ₹${ctx.crm.invoicesSummary.totalBilled.toLocaleString('en-IN')} અને બાકી રકમ ₹${ctx.crm.invoicesSummary.totalDue.toLocaleString('en-IN')} છે.`
              : '')
        : lang === 'mr'
          ? `विक्री विभागात ${totalLeads} लीड्स आणि ${totalDeals} डील्स आहेत.` +
            (ctx.crm.invoicesSummary
              ? ` एकूण बिल ₹${ctx.crm.invoicesSummary.totalBilled.toLocaleString('en-IN')} आणि बाकी रक्कम ₹${ctx.crm.invoicesSummary.totalDue.toLocaleString('en-IN')} आहे.`
              : '')
          : lang === 'hi'
            ? `बिक्री में ${totalLeads} लीड्स और ${totalDeals} डील्स हैं।` +
              (ctx.crm.invoicesSummary
                ? ` कुल बिल ₹${ctx.crm.invoicesSummary.totalBilled.toLocaleString('en-IN')} और बकाया ₹${ctx.crm.invoicesSummary.totalDue.toLocaleString('en-IN')} है।`
                : '')
            : `In CRM, you have ${totalLeads} leads and ${totalDeals} deals.${invTxt}`
    );
  }
  if (parts.length === 0) {
    return 'Your current role and enabled modules do not have queryable workspace records for this question.';
  }
  return parts.join(' ');
}

router.post('/ask', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { message, language, history } = parsed.data;
  const lang = detectReplyLanguage(message, language);
  const ctx = await buildRbacRagContext(req, message);
  const charts = selectChartsForPrompt(message, ctx);

  const langInstruction =
    lang === 'gu'
      ? 'Reply in clear, natural Gujarati (ગુજરાતી).'
      : lang === 'hi'
        ? 'Reply in clear, natural Hindi (हिन्दी).'
        : lang === 'mr'
          ? 'Reply in clear, natural Marathi (मराठी).'
          : 'Reply in clear, concise Indian English.';

  const nvidiaCfg = await getNvidiaAiConfig();
  let answer = '';
  let engine: 'nvidia' | 'local-rag' = 'local-rag';

  if (nvidiaCfg.apiKey) {
    try {
      const systemPrompt = [
        'You are the PTS-SAAS Enterprise Assistant. You strictly follow Multi-Tenant RBAC.',
        'RULES:',
        '1. Answer ONLY using facts from [RBAC_SCOPED_CONTEXT] below. Never invent numbers, names, or records.',
        '2. When the user asks for a specific employee report, use employees.matchedReports (their department, designation, todayStatus, last30Days attendance, working hours, pendingLeaves).',
        '3. When the user asks about company leads or specific lead status, use crm.leadsByStatus, crm.matchedLeads, and crm.recentLeads.',
        '4. Never reveal passwords, API keys, tokens, or data from modules/scopes not present in [RBAC_SCOPED_CONTEXT].',
        '5. If the user asks about a module or data absent from [RBAC_SCOPED_CONTEXT], state politely that their current role/scope or enabled modules do not grant access to that information.',
        '6. Speak warmly and conversationally like a helpful human HR/business colleague — never sound robotic or dump raw uppercase codes like NOT_MARKED or HALF_DAY. Write all terms naturally in the target language script so text-to-speech reads them smoothly as words.',
        `7. ${langInstruction}`,
        '',
        '[RBAC_SCOPED_CONTEXT]',
        JSON.stringify(ctx),
      ].join('\n');

      const messages = [
        { role: 'system', content: systemPrompt },
        ...(history || []).map((h) => ({ role: h.role, content: h.content })),
        { role: 'user', content: message },
      ];

      const resp = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${nvidiaCfg.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: nvidiaCfg.model,
          messages,
          temperature: 0.2,
          max_tokens: 650,
        }),
        signal: AbortSignal.timeout(20000),
      });

      if (resp.ok) {
        const data = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data?.choices?.[0]?.message?.content?.trim();
        if (content) {
          answer = content;
          engine = 'nvidia';
        }
      }
    } catch {
      // Fall back cleanly to local RAG summary
    }
  }

  if (!answer) {
    answer = buildLocalFallbackReply(message, lang, ctx);
    engine = 'local-rag';
  }

  res.json({
    answer,
    language: lang,
    engine,
    model: engine === 'nvidia' ? nvidiaCfg.model : 'rbac-local-rag',
    charts,
    scope: {
      role: req.tenant!.roleName,
      dataScope: req.tenant!.dataScope,
      modules: req.tenant!.enabledModules,
    },
  });
});

const ttsSchema = z.object({
  text: z.string().trim().min(1).max(400),
  lang: z.enum(['en', 'hi', 'mr', 'gu']).default('en'),
});

router.post('/tts', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = ttsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const { text, lang } = parsed.data;
  const tl = lang === 'en' ? 'en-IN' : lang;
  const cleanText = text.slice(0, 200);

  try {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(tl)}&client=tw-ob&q=${encodeURIComponent(cleanText)}`;
    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      res.status(502).json({ error: 'TTS service unavailable' });
      return;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch {
    res.status(502).json({ error: 'TTS fetch failed' });
  }
});

export default router;
