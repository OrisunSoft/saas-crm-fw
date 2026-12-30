// Adds made-up deals and leads to the demo client "acme". Safe to run again.
import { RowDataPacket } from 'mysql2/promise';
import { pool, queryRows, withTransaction } from '../config/db.js';
import { toMySqlUtcDatetime } from '../utils/time.js';

const DEALS_IN_STAGE = { NEW: 6, QUALIFICATION: 9, PROPOSAL: 8, NEGOTIATION: 10, WON: 5, LOST: 4 };
const PROBABILITY = { NEW: 10, QUALIFICATION: 25, PROPOSAL: 50, NEGOTIATION: 75, WON: 100, LOST: 0 };
const LEADS_IN_STAGE = {
  NEW: 6, CONTACTED: 5, PROPOSAL_SENT: 4, DEMO_SCHEDULED: 3,
  NEGOTIATION: 3, CLOSED_WON: 2, NOT_CONVERTED: 2,
};
const SOURCES = ['Website', 'Referral', 'Website', 'Phone call', 'Exhibition', 'Referral', 'Website'];
const PRODUCTS = ['Machine parts', 'Yearly service', 'Tool set', 'Spare parts', 'Design work'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'];

const daysAgo = (days: number) => toMySqlUtcDatetime(new Date(Date.now() - days * 86_400_000));

const [owner] = await queryRows<RowDataPacket[]>(
  `SELECT t.id AS tenant_id, m.user_id
   FROM tenants t
   JOIN memberships m ON m.tenant_id = t.id
   JOIN users u ON u.id = m.user_id AND NOT u.is_platform_admin
   WHERE t.business_name LIKE 'Acme%' ORDER BY m.user_id LIMIT 1`
);
const existing = await queryRows<RowDataPacket[]>(
  `SELECT id FROM crm_deals WHERE tenant_id = ? AND deal_title LIKE 'Demo:%' LIMIT 1`,
  [owner.tenant_id]
);

if (existing.length > 0) {
  console.log('Demo sales are already there');
} else {
  await withTransaction(async (conn) => {
    let n = 0;
    for (const [stage, count] of Object.entries(DEALS_IN_STAGE)) {
      for (let i = 0; i < count; i++, n++) {
        await conn.query(
          `INSERT INTO crm_deals
           (tenant_id, deal_title, deal_value, stage, probability, expected_close_date,
            assigned_to, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            owner.tenant_id, `Demo: ${PRODUCTS[n % 5]} ${n + 1}`, 40_000 + ((n * 37) % 23) * 15_000,
            stage, PROBABILITY[stage as keyof typeof PROBABILITY], daysAgo(-10 - n).slice(0, 10),
            owner.user_id, daysAgo((n * n * 7 + n * 13) % 160),
          ]
        );
      }
    }
    n = 0;
    for (const [status, count] of Object.entries(LEADS_IN_STAGE)) {
      for (let i = 0; i < count; i++, n++) {
        await conn.query(
          `INSERT INTO crm_leads
           (tenant_id, company_name, contact_person, phone, source, estimated_value, status,
            priority, assigned_to, next_followup, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            owner.tenant_id, `Demo Company ${n + 1}`, `Demo contact ${n + 1}`,
            `00000 222${String(n).padStart(2, '0')}`, SOURCES[n % 7], 25_000 + ((n * 29) % 17) * 10_000,
            status, PRIORITIES[n % 3], owner.user_id, daysAgo(((n * 5) % 12) - 9), daysAgo(n * 6),
          ]
        );
      }
    }
  });
  console.log('Added demo deals and leads');
}
await pool.end();
