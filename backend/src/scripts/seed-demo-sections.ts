// Fills the sections that the other demo scripts leave empty: punches, machines, requests,
// documents and all of CRM. Run it after them. Safe to run again.
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import bcrypt from 'bcryptjs';
import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { execSql, pool, queryRows, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { setOwnRole } from '../utils/tenants.js';
import { approversOf, loginsOfPayroll, notify, sendReminders } from '../utils/notify.js';
import { endOfLocalDay, toMySqlUtcDatetime } from '../utils/time.js';

if (env.isProduction) {
  console.error('Demo data is for development only');
  process.exit(1);
}

const GATE = 'Demo gate';
const DAY = 86_400_000;
const daysAgo = (days: number) => toMySqlUtcDatetime(new Date(Date.now() - days * DAY));
const dayAgo = (days: number) => daysAgo(days).slice(0, 10);

/** What the client sells, and where its gate is (a point in the city, not a real address). */
const CLIENTS: Record<string, { gate: [number, number]; services: [string, string, number][] }> = {
  'acme-precision': {
    gate: [18.6298, 73.8422],
    services: [
      ['Machine parts', 'Parts', 48000], ['Yearly service', 'Service', 36000],
      ['Tool set', 'Parts', 22000], ['Design work', 'Design', 55000],
    ],
  },
  sahyadri: {
    gate: [18.6298, 73.7997],
    services: [
      ['Gear housing batch', 'Production', 62000], ['CNC job work', 'Production', 28000],
      ['Quality inspection', 'Service', 15000], ['Prototype part', 'Design', 45000],
    ],
  },
  tapi: { gate: [21.1702, 72.8311], services: [] },
  nilgiri: {
    gate: [11.0168, 76.9558],
    services: [
      ['Office lunch plan', 'Catering', 54000], ['Festival sweet boxes', 'Packed food', 32000],
      ['Event catering', 'Catering', 78000], ['Ready-to-cook packs', 'Packed food', 18000],
    ],
  },
  charminar: {
    gate: [17.385, 78.4867],
    services: [
      ['Website', 'Development', 85000], ['Mobile app', 'Development', 180000],
      ['Yearly support', 'Support', 60000], ['Cloud setup', 'Operations', 45000],
    ],
  },
  narmada: { gate: [22.7196, 75.8577], services: [] },
};

const BUYERS = [
  ['Sunrise Demo Traders', 'Retail', 'Pune', 'Maharashtra'],
  ['Blue Lake Demo Hotels', 'Hospitality', 'Udaipur', 'Rajasthan'],
  ['Green Field Demo Agro', 'Agriculture', 'Nashik', 'Maharashtra'],
  ['Silver Oak Demo School', 'Education', 'Bengaluru', 'Karnataka'],
  ['Red Brick Demo Builders', 'Construction', 'Ahmedabad', 'Gujarat'],
  ['Morning Star Demo Clinic', 'Healthcare', 'Chennai', 'Tamil Nadu'],
];

async function insert(conn: PoolConnection, table: string, row: Record<string, unknown>) {
  const [result] = await conn.query<ResultSetHeader>(`INSERT INTO ?? SET ?`, [table, row]);
  return result.insertId;
}

/** A picture that says "sample", stored the way an upload would be. */
async function saveSample(file: string, title: string, name: string) {
  const picture = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"
        font-family="Helvetica, Arial, sans-serif">
        <rect width="640" height="400" fill="#f8fafc"/>
        <rect x="16" y="16" width="608" height="368" rx="16" fill="none" stroke="#94a3b8"/>
        <text x="48" y="90" font-size="32" font-weight="700" fill="#0f172a">${title}</text>
        <text x="48" y="140" font-size="24" fill="#334155">${name}</text>
        <text x="48" y="340" font-size="20" fill="#b91c1c">SAMPLE. Not a real document.</text>
      </svg>`
    )
  ).png().toBuffer();
  await fs.mkdir(env.uploadDir, { recursive: true });
  await fs.writeFile(path.join(env.uploadDir, file), picture);
  return { file_path: `/uploads/${file}`, file_type: 'image/png', file_size: picture.length };
}

async function addAttendance(conn: PoolConnection, tid: number, slug: string, staff: RowDataPacket[]) {
  const [latitude, longitude] = CLIENTS[slug].gate;
  const branchId = staff[0].branch_id;
  const gateId = await insert(conn, 'geofences', {
    tenant_id: tid, branch_id: branchId, fence_name: GATE, latitude, longitude, radius_meters: 200,
  });
  // Without a key the server refuses every message in the name of this machine.
  const deviceId = await insert(conn, 'biometric_devices', {
    tenant_id: tid, branch_id: branchId, serial_number: `DEMO-${slug}-01`, device_name: 'Demo gate machine',
    model: 'Demo model', last_seen_at: daysAgo(0),
  });

  for (const [n, person] of staff.entries()) {
    const at = { tenant_id: tid, employee_id: person.id };
    const method = ['BIOMETRIC', 'GPS', 'WEB'][n % 3];
    if (method === 'BIOMETRIC') {
      await insert(conn, 'device_employee_map', { ...at, device_id: deviceId, device_pin: n + 1 });
    }
    const details = {
      BIOMETRIC: [null, null, null, null, null, deviceId, n + 1],
      GPS: [latitude, longitude, gateId, 20 + n * 6, true, null, null],
      WEB: [null, null, null, null, null, null, null],
    }[method];
    for (const [type, column] of [['IN', 'login_time'], ['OUT', 'logout_time']]) {
      await conn.query(
        `INSERT INTO attendance_punches
           (tenant_id, employee_id, punched_at, punch_type, punch_method, latitude, longitude,
            geofence_id, distance_meters, within_geofence, device_id, device_pin)
         SELECT tenant_id, employee_id, ??, ?, ?, ?
         FROM attendance_days
         WHERE tenant_id = ? AND employee_id = ? AND ?? IS NOT NULL`,
        [column, type, method, details, tid, person.id, column]
      );
    }
  }
  // For the review tabs: two GPS punches from too far away and two PINs that nobody has.
  await conn.query(
    `UPDATE attendance_punches
     SET punch_status = 'FLAGGED', within_geofence = FALSE, distance_meters = 640,
         status_reason = 'Outside geofence (640m > 200m)'
     WHERE tenant_id = ? AND punch_method = 'GPS' ORDER BY punched_at DESC LIMIT 2`,
    [tid]
  );
  for (const pin of [98, 99]) {
    await insert(conn, 'attendance_punches', {
      tenant_id: tid, punch_type: 'UNKNOWN', punch_method: 'BIOMETRIC', punched_at: daysAgo(pin - 97),
      device_id: deviceId, device_pin: pin,
    });
  }
}

/** Requests that wait for a manager, and one of each that was refused. */
async function addRequests(conn: PoolConnection, tid: number, staff: RowDataPacket[], ownerId: number) {
  const refused = { approval_status: 'REJECTED', approved_by: ownerId, approved_at: daysAgo(2) };
  const [types] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM leave_types WHERE tenant_id = ? ORDER BY id`,
    [tid]
  );
  const leaves: [who: number, start: number, days: number, reason: string, more?: object][] = [
    [0, 7, 1, 'Family function'], [1, 12, 2, 'Going to my home town'],
    [2, 9, 3, 'Personal work', refused],
  ];
  const asks: { about: 'leave' | 'correction'; id: number; person: RowDataPacket; values: object }[] = [];
  for (const [i, [who, start, days, reason, more]] of leaves.entries()) {
    const person = staff[who];
    const id = await insert(conn, 'leave_requests', {
      tenant_id: tid, employee_id: person.id, leave_type_id: types[i % types.length].id,
      start_date: dayAgo(-start), end_date: dayAgo(-start - days + 1), total_days: days, reason, ...more,
    });
    if (!more) asks.push({ about: 'leave', id, person, values: { n: days, date: dayAgo(-start) } });
  }

  const [forgotten] = await conn.query<RowDataPacket[]>(
    `SELECT employee_id, DATE_FORMAT(attendance_date, '%Y-%m-%d') AS day, login_time
     FROM attendance_days
     WHERE tenant_id = ? AND logout_time IS NULL AND attendance_date < ?
     ORDER BY attendance_date DESC LIMIT 3`,
    [tid, dayAgo(1)]
  );
  for (const [i, { employee_id, day, login_time }] of forgotten.entries()) {
    const id = await insert(conn, 'attendance_regularizations', {
      tenant_id: tid, employee_id, attendance_date: day,
      requested_login: toMySqlUtcDatetime(login_time),
      requested_logout: toMySqlUtcDatetime(new Date(login_time.getTime() + DAY * 0.375)),
      reason: 'I forgot to check out', ...(i === 2 ? refused : {}),
    });
    const person = staff.find((one) => one.id === employee_id)!;
    if (i < 2) asks.push({ about: 'correction', id, person, values: { date: day } });
  }

  await conn.query(
    `INSERT IGNORE INTO leave_balances (tenant_id, employee_id, leave_type_id, leave_year, allotted)
     SELECT e.tenant_id, e.id, l.id, ?, l.annual_quota
     FROM employees e JOIN leave_types l ON l.tenant_id = e.tenant_id WHERE e.tenant_id = ?`,
    [dayAgo(0).slice(0, 4), tid]
  );
  await conn.query(
    `UPDATE leave_balances b SET used = (
       SELECT COALESCE(SUM(r.total_days), 0) FROM leave_requests r
       WHERE r.tenant_id = b.tenant_id AND r.employee_id = b.employee_id
         AND r.leave_type_id = b.leave_type_id AND YEAR(r.start_date) = b.leave_year
         AND r.approval_status = 'APPROVED')
     WHERE b.tenant_id = ?`,
    [tid]
  );
  return asks;
}

async function addPapers(conn: PoolConnection, tid: number, slug: string, staff: RowDataPacket[], ownerId: number) {
  const papers = ['Identity proof', 'Address proof', 'Bank passbook', 'Degree certificate'];
  for (const [n, person] of staff.entries()) {
    const at = { tenant_id: tid, employee_id: person.id };
    for (const type of ['Offer letter', papers[n % 4]]) {
      const isOffer = type === 'Offer letter';
      const status = isOffer ? 'VERIFIED' : ['VERIFIED', 'PENDING', 'VERIFIED', 'PENDING', 'REJECTED'][n % 5];
      const file = `demo-${slug}-${n + 1}-${isOffer ? 'offer' : 'proof'}.png`;
      await insert(conn, 'employee_documents', {
        ...at, document_type: type, document_name: `${type} (sample).png`,
        ...(await saveSample(file, type, person.full_name)),
        uploaded_by: ownerId, verification_status: status,
        verified_by: status === 'PENDING' ? null : ownerId, uploaded_at: daysAgo(30 - n),
      });
    }
    await insert(conn, 'employee_status_history', {
      ...at, new_status: person.employment_status, reason: 'Initial onboarding', changed_by: ownerId,
      changed_at: `${person.joined} 06:00:00`,
    });
  }
}

async function addCrm(conn: PoolConnection, tid: number, slug: string, team: number[]) {
  const ownerId = team[0];
  const someone = (n: number) => team[n % team.length];
  const { services } = CLIENTS[slug];
  const own = { tenant_id: tid };
  const withTax = (amount: number) => ({ tax_amount: amount * 0.18, discount_amount: 0 });

  const serviceIds: number[] = [];
  for (const [service_name, category, base_price] of services) {
    serviceIds.push(await insert(conn, 'crm_services', {
      ...own, service_name, category, base_price, description: `${service_name}, demo entry`,
      billing_type: service_name.startsWith('Yearly') ? 'YEARLY' : 'ONE_TIME', estimated_duration: '3 weeks',
    }));
  }

  const buyers: number[] = [];
  for (const [i, [company_name, industry, city, state]] of BUYERS.entries()) {
    const domain = `${company_name.split(' ').slice(0, 2).join('').toLowerCase()}.example`;
    buyers.push(await insert(conn, 'crm_clients', {
      ...own, company_name, industry, city, state, contact_person: `Demo contact ${i + 1}`,
      email: `office@${domain}`, phone: `00000 4440${i}`, website: `www.${domain}`,
      gst_number: `00AAAAA000${i}A1Z0`, billing_address: `${i + 1} Demo Road, ${city}`, postal_code: '000000',
      account_manager: someone(i), status: i === 5 ? 'INACTIVE' : 'ACTIVE', created_at: daysAgo(120 - i * 15),
    }));
  }

  // Every deal that got as far as a proposal belongs to a client and has that proposal.
  const [deals] = await conn.query<RowDataPacket[]>(
    `SELECT id, stage FROM crm_deals
     WHERE tenant_id = ? AND deal_title LIKE 'Demo:%' AND stage IN ('PROPOSAL', 'NEGOTIATION', 'WON', 'LOST')
     ORDER BY FIELD(stage, 'WON', 'NEGOTIATION', 'PROPOSAL', 'LOST'), id`,
    [tid]
  );
  const answers: Record<string, string> = {
    WON: 'ACCEPTED', NEGOTIATION: 'VIEWED', PROPOSAL: 'SENT', LOST: 'REJECTED',
  };
  for (const [i, deal] of deals.entries()) {
    const client_id = buyers[i % 5];
    const [name, , price] = services[i % 4];
    const [extraName, , extraPrice] = services[(i + 1) % 4];
    const subtotal = price * 2 + extraPrice;
    const answered = ['WON', 'LOST'].includes(deal.stage);
    await conn.query(`UPDATE crm_deals SET client_id = ? WHERE tenant_id = ? AND id = ?`, [client_id, tid, deal.id]);
    const proposal_id = await insert(conn, 'crm_proposals', {
      ...own, deal_id: deal.id, client_id, proposal_number: `PROP-D${String(i + 1).padStart(3, '0')}`,
      title: `${name} for ${BUYERS[i % 5][0]}`, total_amount: subtotal, ...withTax(subtotal),
      final_amount: subtotal * 1.18, status: answers[deal.stage], valid_until: dayAgo(answered ? 5 : -20 - i),
      sent_at: daysAgo(12 + i), responded_at: answered ? daysAgo(6) : null,
      terms_conditions: '50% before the work starts, the rest after delivery.', created_by: someone(i),
      created_at: daysAgo(14 + i),
    });
    for (const [service_name, quantity, unit_price] of [[name, 2, price], [extraName, 1, extraPrice]]) {
      await insert(conn, 'crm_proposal_items', { ...own, proposal_id, service_name, quantity, unit_price });
    }
  }

  const won = deals.filter((deal) => deal.stage === 'WON');
  const projects: { id: number; client: number }[] = [];
  const plans: [status: string, progress: number, start: number, end: number][] = [
    ['COMPLETED', 100, 80, 20], ['IN_PROGRESS', 60, 35, -15], ['IN_PROGRESS', 25, 12, -40],
    ['ON_HOLD', 40, 50, -5], ['PLANNED', 0, -6, -60],
  ];
  const steps = ['Talk to the client', 'Make the plan', 'Do the work', 'Check the quality', 'Hand over'];
  for (const [i, [status, progress, start, end]] of plans.entries()) {
    const isDone = status === 'COMPLETED';
    const id = await insert(conn, 'crm_projects', {
      ...own, client_id: buyers[i], deal_id: won[i]?.id ?? null, status, progress,
      project_name: `${services[i % 4][0]}, ${BUYERS[i][0]}`, project_code: `PRJ-D${i + 1}`,
      start_date: dayAgo(start), deadline: dayAgo(end), completion_date: isDone ? dayAgo(end + 2) : null,
      budget: services[i % 4][2] * 3, priority: ['MEDIUM', 'HIGH', 'URGENT', 'LOW', 'MEDIUM'][i],
      project_manager: someone(i),
    });
    projects.push({ id, client: buyers[i] });
    await insert(conn, 'crm_project_services', {
      ...own, project_id: id, service_id: serviceIds[i % 4], agreed_price: services[i % 4][2] * 3,
    });
    for (const [s, task_title] of steps.entries()) {
      const finished = (s + 1) * 20 <= progress;
      const isNext = !finished && s * 20 <= progress && status === 'IN_PROGRESS';
      const due = start - ((start - end) * (s + 1)) / steps.length;
      const hours = 6 + s * 4;
      await insert(conn, 'crm_project_tasks', {
        ...own, project_id: id, task_title, assigned_to: someone(i + s),
        status: finished ? 'COMPLETED' : isNext ? (i === 1 ? 'REVIEW' : 'IN_PROGRESS') : 'TODO',
        priority: ['LOW', 'MEDIUM', 'HIGH', 'MEDIUM'][s % 4], start_date: dayAgo(due + 5), due_date: dayAgo(due),
        completed_at: finished ? daysAgo(Math.max(due, 1)) : null, estimated_hours: hours,
        actual_hours: finished ? hours + (s % 3) - 1 : isNext ? hours / 2 : 0,
      });
    }
  }

  const meetings: [title: string, type: string, day: number, start: string, end: string, status: string][] = [
    ['First talk about the order', 'CLIENT', 18, '11:00', '11:45', 'COMPLETED'],
    ['Weekly sales meeting', 'INTERNAL', 6, '10:00', '10:30', 'COMPLETED'],
    ['Visit to the site', 'PROJECT', 3, '15:00', '16:30', 'CANCELLED'],
    ['Progress of the project', 'PROJECT', -1, '12:00', '12:45', 'SCHEDULED'],
    ['Price talk', 'CLIENT', -3, '16:00', '16:30', 'SCHEDULED'],
    ['Plan for next month', 'INTERNAL', -6, '10:00', '11:00', 'RESCHEDULED'],
  ];
  for (const [i, [meeting_title, meeting_type, day, start_time, end_time, status]] of meetings.entries()) {
    const project = meeting_type === 'PROJECT' ? projects[i % 3] : null;
    await insert(conn, 'crm_meetings', {
      ...own, meeting_title, meeting_type, meeting_date: dayAgo(day), start_time, end_time, status,
      client_id: meeting_type === 'INTERNAL' ? null : project?.client ?? buyers[i % 5],
      project_id: project?.id ?? null, organizer_id: someone(i), location: 'Meeting room 1',
      agenda: 'What is done, what is next', meeting_notes: status === 'COMPLETED' ? 'All agreed' : null,
    });
  }

  const tickets: [subject: string, category: string, priority: string, status: string][] = [
    ['Delivery came late', 'Delivery', 'HIGH', 'OPEN'], ['Wrong amount on the invoice', 'Billing', 'URGENT', 'IN_PROGRESS'],
    ['Need a copy of the invoice', 'Billing', 'LOW', 'RESOLVED'], ['Question about the warranty', 'General', 'MEDIUM', 'WAITING_FOR_CLIENT'],
    ['Part does not fit', 'Quality', 'HIGH', 'OPEN'], ['Change the contact person', 'General', 'LOW', 'CLOSED'],
  ];
  for (const [i, [subject, category, priority, status]] of tickets.entries()) {
    const isDone = ['RESOLVED', 'CLOSED'].includes(status);
    await insert(conn, 'crm_support_tickets', {
      ...own, ticket_number: `TKT-D${String(i + 1).padStart(3, '0')}`, client_id: buyers[i % 5], subject,
      description: `${subject}. Demo ticket.`, category, priority, status, assigned_to: someone(i + 1),
      created_by: ownerId, resolution: isDone ? 'Solved on the phone' : null,
      resolved_at: isDone ? daysAgo(i) : null, created_at: daysAgo(i * 3 + 1),
    });
  }

  const invoices: [status: string, issued: number, due: number, paidPart: number][] = [
    ['PAID', 75, 45, 1], ['PAID', 48, 18, 1], ['PARTIALLY_PAID', 25, -5, 0.5], ['OVERDUE', 40, 10, 0],
    ['SENT', 8, -22, 0], ['PARTIALLY_PAID', 38, 8, 0.4], ['DRAFT', 1, -29, 0],
  ];
  const methods = ['UPI', 'BANK_TRANSFER', 'CHEQUE', 'CASH'];
  const invoiceIds: number[] = [];
  for (const [i, [status, issued, due, paidPart]] of invoices.entries()) {
    const client_id = buyers[i % 5];
    const [item_description, , unit_price] = services[i % 4];
    const quantity = 1 + (i % 3);
    const subtotal = quantity * unit_price;
    const total = subtotal * 1.18;
    const amount = Math.round(total * paidPart);
    const invoice_id = await insert(conn, 'crm_invoices', {
      ...own, client_id, project_id: projects[i]?.id ?? null, status,
      invoice_number: `INV-D${String(i + 1).padStart(3, '0')}`, issue_date: dayAgo(issued), due_date: dayAgo(due),
      subtotal, ...withTax(subtotal), total_amount: total, amount_paid: paidPart === 1 ? total : amount,
      notes: 'Demo invoice', created_by: ownerId, created_at: daysAgo(issued),
    });
    invoiceIds.push(invoice_id);
    await insert(conn, 'crm_invoice_items', { ...own, invoice_id, item_description, quantity, unit_price });
    if (paidPart > 0) {
      await insert(conn, 'crm_payments', {
        ...own, invoice_id, client_id, payment_reference: `PAY-D${i + 1}`, amount: paidPart === 1 ? total : amount,
        payment_date: daysAgo(issued - 6), payment_method: methods[i % 4], status: 'SUCCESS',
        received_by: ownerId, notes: 'Demo payment',
      });
    }
  }

  for (const [i, [title, visibility]] of [['Contract', 'CLIENT'], ['Price list', 'INTERNAL'], ['Work plan', 'CLIENT']].entries()) {
    await insert(conn, 'crm_documents', {
      ...own, document_name: `${title} (sample).png`, visibility, uploaded_by: someone(i),
      ...(await saveSample(`demo-${slug}-crm-${i + 1}.png`, title, BUYERS[i][0])),
      client_id: buyers[i], project_id: projects[i].id, uploaded_at: daysAgo(10 + i * 4),
    });
  }

  const [leads] = await conn.query<RowDataPacket[]>(
    `SELECT id, status FROM crm_leads WHERE tenant_id = ? AND company_name LIKE 'Demo Company%' ORDER BY id LIMIT 12`,
    [tid]
  );
  for (const [i, lead] of leads.entries()) {
    const isOpen = !['CLOSED_WON', 'NOT_CONVERTED'].includes(lead.status);
    const next_followup = isOpen ? daysAgo((i % 6) - 4) : null;
    for (const [activity_type, description, day] of [
      ['CALL', 'First call. Asked about price and delivery time.', 9 + i],
      [['EMAIL', 'WHATSAPP', 'MEETING'][i % 3], 'Sent the details they asked for.', 4],
    ]) {
      await insert(conn, 'crm_lead_activities', {
        ...own, lead_id: lead.id, user_id: someone(i), activity_type, description,
        activity_date: daysAgo(Number(day)), next_followup: day === 4 ? next_followup : null,
      });
    }
    await conn.query(`UPDATE crm_leads SET next_followup = ? WHERE tenant_id = ? AND id = ?`, [next_followup, tid, lead.id]);
  }
}

/** Acme's staff script adds two weeks of attendance and no salaries. This makes a whole month of it. */
async function addAcmePay(tid: number, ownerId: number) {
  const pay = await queryRows<RowDataPacket[]>(`SELECT 1 FROM salaries WHERE tenant_id = ? LIMIT 1`, [tid]);
  const staff = await queryRows<RowDataPacket[]>(
    `SELECT DISTINCT e.id, e.full_name FROM employees e
     JOIN attendance_days d ON d.tenant_id = e.tenant_id AND d.employee_id = e.id
     WHERE e.tenant_id = ? ORDER BY e.id`,
    [tid]
  );
  if (pay.length > 0 || staff.length === 0) return;

  await withTransaction(async (conn) => {
    // The same days again, two weeks earlier. Days still open today get a full shift.
    await conn.query(
      `INSERT IGNORE INTO attendance_days
         (tenant_id, employee_id, attendance_date, shift_id, login_time, logout_time,
          working_hours, attendance_status, is_late)
       SELECT tenant_id, employee_id, attendance_date - INTERVAL 14 DAY, shift_id,
              login_time - INTERVAL 14 DAY,
              COALESCE(logout_time, login_time + INTERVAL 9 HOUR) - INTERVAL 14 DAY,
              IF(logout_time IS NULL, 9, working_hours), attendance_status, is_late
       FROM attendance_days
       WHERE tenant_id = ? AND attendance_date - INTERVAL 14 DAY >= ?`,
      [tid, `${dayAgo(0).slice(0, 7)}-01`]
    );
    await conn.query(`UPDATE business_settings SET ? WHERE tenant_id = ? AND legal_name IS NULL`, [
      {
        legal_name: 'Acme Precision (Demo) Pvt Ltd', address: '1 Demo Estate, Pune, Maharashtra',
        phone: '00000 00000', email: 'accounts@acme.example', website: 'www.acme.example',
        gstin: '00AAAAA0000A1Z0', pan: 'AAAAA0000A', tan: 'AAAA00000A',
        late_rule: 'BY_MINUTE', early_rule: 'BY_MINUTE', pf_percent: 12, esi_percent: 0.75,
        professional_tax: 200, professional_tax_from: 10000,
      },
      tid,
    ]);
    for (const [n, { id }] of staff.entries()) {
      const basic = 9000 + ((n * 7) % 12) * 1500;
      await insert(conn, 'salaries', {
        employee_id: id, tenant_id: tid, basic, hra: basic * 0.4, allowance: basic * 0.6,
      });
    }
    for (const [n, note] of ['School fees', 'Medical'].entries()) {
      await insert(conn, 'salary_advances', {
        tenant_id: tid, employee_id: staff[n * 3].id, amount: 6000, monthly_deduction: 2000,
        given_on: dayAgo(12 + n), note, created_by: ownerId,
      });
    }
    await conn.query(
      `INSERT INTO attendance_regularizations
         (tenant_id, employee_id, attendance_date, requested_login, requested_logout, reason)
       SELECT tenant_id, employee_id, attendance_date, login_time - INTERVAL 30 MINUTE, logout_time,
              'I was at a client first'
       FROM attendance_days
       WHERE tenant_id = ? AND is_late AND logout_time IS NOT NULL
       ORDER BY attendance_date DESC, employee_id LIMIT 2`,
      [tid]
    );
  });
  console.log('Added salaries for Acme');
}

/** Days until each demo client's modules end, so the Renewals page has something to show. */
const ENDS_IN_DAYS: Record<string, Record<string, number>> = {
  'acme-precision': { attendance: 210, employee: 210, crm: 95 },
  sahyadri: { attendance: 25, employee: 160, crm: 160 },
  tapi: { attendance: 300, employee: 300 },
  nilgiri: { attendance: 60, employee: 60, crm: 60 },
  charminar: { attendance: 130, employee: 130, crm: 12 },
  narmada: { attendance: 180, employee: 180 },
};

async function addEndDates(tid: number, slug: string) {
  const dated = await queryRows<RowDataPacket[]>(
    `SELECT 1 FROM tenant_modules WHERE tenant_id = ? AND expires_at IS NOT NULL LIMIT 1`,
    [tid]
  );
  if (dated.length > 0) return;
  for (const [code, days] of Object.entries(ENDS_IN_DAYS[slug] ?? {})) {
    await execSql(
      `UPDATE tenant_modules SET expires_at = ? WHERE tenant_id = ? AND module_code = ?`,
      [toMySqlUtcDatetime(endOfLocalDay(dayAgo(-days), 'Asia/Kolkata')), tid, code]
    );
  }
}

/** Managers of Acme, each with other features. They already work there. */
const ACME_MANAGERS: Record<string, string[]> = {
  'Meera Iyer': [
    'people.view', 'people.manage', 'employee.view', 'employee.manage', 'employee.documents.verify',
    'attendance.view', 'attendance.approve', 'leave.approve', 'chat.use',
  ],
  'Karan Mehta': ['crm.view', 'crm.manage', 'crm.billing', 'chat.use'],
  'Vikram Patil': [
    'people.view', 'attendance.punch', 'attendance.view', 'attendance.approve', 'attendance.kiosk',
    'attendance.face.enroll', 'leave.apply', 'leave.approve', 'chat.use',
  ],
};

async function addAcmeManagers(tid: number) {
  const passwordHash = await bcrypt.hash('Demo@1234', 10);
  for (const [fullName, permissions] of Object.entries(ACME_MANAGERS)) {
    const [person] = await queryRows<RowDataPacket[]>(
      `SELECT id FROM employees WHERE tenant_id = ? AND full_name = ? AND user_id IS NULL LIMIT 1`,
      [tid, fullName]
    );
    const email = `${fullName.toLowerCase().replace(' ', '.')}@acme.example`;
    const [login] = await queryRows<RowDataPacket[]>(`SELECT id FROM users WHERE email = ?`, [email]);
    if (!person || login) continue;
    await withTransaction(async (conn) => {
      const userId = await insert(conn, 'users', {
        full_name: fullName, email, password_hash: passwordHash,
      });
      const roleId = await setOwnRole(conn, tid, userId, permissions);
      await insert(conn, 'memberships', {
        tenant_id: tid, user_id: userId, role_id: roleId, data_scope: 'ALL', account_status: 'ACTIVE',
      });
      await conn.query(`UPDATE employees SET user_id = ? WHERE id = ?`, [userId, person.id]);
    });
  }
}

/** Sender and receiver are places in the team: 0 is the main account. No receiver: the whole team. */
const TALK: { from: number; to?: number; hoursAgo: number; text: string; tag?: number }[] = [
  { from: 0, hoursAgo: 27, text: 'Good morning team 👋 This is our new team chat.' },
  { from: 1, hoursAgo: 26.8, text: 'Good morning! Looks great 🎉' },
  { from: 2, hoursAgo: 26.5, text: '👍' },
  { from: 0, hoursAgo: 5, text: '{tag} please send me the list for next week.', tag: 1 },
  { from: 1, hoursAgo: 4.8, text: 'Sure, you will have it by 4 pm 📋' },
  { from: 2, hoursAgo: 3, text: '{tag} the visitors from the head office come at 3 pm.', tag: 0 },
  { from: 1, to: 0, hoursAgo: 2.5, text: 'The list is ready. Can we talk for five minutes?' },
  { from: 0, to: 1, hoursAgo: 2.4, text: 'Yes, call me after lunch 📞' },
  { from: 2, to: 0, hoursAgo: 2, text: 'I need one more person at the gate tomorrow 🙏' },
];

async function addChat(tid: number, team: number[]) {
  const [talked] = await queryRows<RowDataPacket[]>(
    `SELECT 1 FROM chat_messages WHERE tenant_id = ? LIMIT 1`,
    [tid]
  );
  if (talked || team.length < 3) return;
  const people = await queryRows<RowDataPacket[]>(`SELECT id, full_name FROM users WHERE id IN (?)`, [team]);
  const nameOf = (place: number) => people.find((p) => p.id === team[place])!.full_name;
  await withTransaction(async (conn) => {
    for (const { from, to, hoursAgo, text, tag } of TALK) {
      await insert(conn, 'chat_messages', {
        tenant_id: tid,
        sender_id: team[from],
        recipient_id: to === undefined ? null : team[to],
        body: tag === undefined ? text : text.replace('{tag}', `@${nameOf(tag)}`),
        mentions: JSON.stringify(tag === undefined ? [] : [team[tag]]),
        created_at: daysAgo(hoursAgo / 24),
      });
    }
    // Logins count unread messages from the day they were made, so this one is older.
    await conn.query(
      `UPDATE memberships SET created_at = LEAST(created_at, ?) WHERE tenant_id = ? AND user_id IN (?)`,
      [daysAgo(2), tid, team]
    );
  });
}

const clients = await queryRows<RowDataPacket[]>(
  `SELECT t.id, t.business_name, t.slug,
          EXISTS (SELECT 1 FROM geofences g WHERE g.tenant_id = t.id AND g.fence_name = ?) AS filled,
          EXISTS (SELECT 1 FROM tenant_modules m
                  WHERE m.tenant_id = t.id AND m.module_code = 'crm' AND m.is_enabled) AS has_crm
   FROM tenants t WHERE t.slug IN (?) ORDER BY t.id`,
  [GATE, Object.keys(CLIENTS)]
);
for (const { id: tid, business_name, slug, filled, has_crm } of clients) {
  if (slug === 'acme-precision') await addAcmeManagers(tid);
  const team = (
    await queryRows<RowDataPacket[]>(
      `SELECT m.user_id FROM memberships m
       JOIN roles r ON r.id = m.role_id
       JOIN users u ON u.id = m.user_id AND NOT u.is_platform_admin
       WHERE m.tenant_id = ? AND m.account_status = 'ACTIVE' AND (r.is_system OR r.role_name = 'Manager' OR r.user_id IS NOT NULL)
       ORDER BY r.is_system DESC, m.user_id`,
      [tid]
    )
  ).map((row) => Number(row.user_id));
  if (slug === 'acme-precision') await addAcmePay(tid, team[0]);
  await addEndDates(tid, slug);
  await addChat(tid, team);
  if (filled) {
    console.log(`${business_name} is already filled`);
    continue;
  }
  const staff = await queryRows<RowDataPacket[]>(
    `SELECT e.id, e.full_name, e.branch_id, e.employment_status,
            DATE_FORMAT(COALESCE(e.joining_date, e.created_at), '%Y-%m-%d') AS joined
     FROM employees e WHERE e.tenant_id = ? ORDER BY e.reporting_manager_id IS NULL, e.id`,
    [tid]
  );
  const asks = await withTransaction(async (conn) => {
    await addAttendance(conn, tid, slug, staff);
    await addPapers(conn, tid, slug, staff, team[0]);
    if (has_crm) await addCrm(conn, tid, slug, team);
    return addRequests(conn, tid, staff, team[0]);
  });
  for (const { about, id, person, values } of asks) {
    const isLeave = about === 'leave';
    await notify(tid, approversOf(tid, person.id, isLeave ? 'leave.approve' : 'attendance.approve'), {
      title: isLeave ? 'Leave request' : 'Correction request',
      message: isLeave
        ? '{name} asks for leave from {date}. Days: {n}'
        : '{name} asks to correct the attendance of {date}.',
      values: { name: person.full_name, ...values }, about, aboutId: id,
    });
  }
  await notify(tid, loginsOfPayroll(tid, '2026-11'), {
    title: 'Payslip ready', message: 'Your payslip for {month} is ready.', values: { month: '2026-11' },
    type: 'SUCCESS', about: 'payslip',
  });
  console.log(`Filled ${business_name}`);
}
await sendReminders();
await pool.end();
