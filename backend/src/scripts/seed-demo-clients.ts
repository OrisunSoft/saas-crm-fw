// Adds five made-up clients with managers, employees, attendance and salaries. Safe to run again.
// Photos are stock pictures, see demo/photos/CREDITS.md. They have no link to these names.
import fs from 'fs/promises';
import path from 'path';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool, queryRows, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { encryptValue } from '../utils/crypto.js';
import { closeMonth, monthDates } from '../utils/payrollMonth.js';
import { createTenant } from '../utils/tenants.js';
import { getLocalBusinessDate, localToUtc, toMySqlUtcDatetime } from '../utils/time.js';

if (env.isProduction) {
  console.error('Demo clients are for development only');
  process.exit(1);
}

const TIMEZONE = 'Asia/Kolkata';
const PASSWORD = 'Demo@1234';

/** Name, m or f for the photo, position and monthly pay. The first 3 or 4 people are managers. */
type Person = [name: string, photo: 'm' | 'f', position: string, pay: number];
interface DemoClient {
  name: string;
  slug: string;
  owner: string;
  address: string;
  branch: string;
  colour: string;
  modules: string[];
  managers: number;
  /** Position to department. Everyone not listed is in the first one. */
  departments: Record<string, string[]>;
  shift: [name: string, start: string, end: string];
  lateRule: 'BY_MINUTE' | 'HALF_DAY';
  people: Person[];
}

const CLIENTS: DemoClient[] = [
  {
    name: 'Sahyadri Auto Works', slug: 'sahyadri', owner: 'Shrikant Deshpande', colour: '#1f2937',
    address: 'Plot 14, Demo Industrial Area, Pune, Maharashtra', branch: 'Pune Plant',
    modules: ['attendance', 'employee', 'crm'], managers: 4,
    departments: {
      Production: [], Quality: ['Quality Manager', 'Quality Inspector'],
      Office: ['HR Manager', 'Accountant', 'Store Keeper'], Sales: ['Sales Manager', 'Sales Executive'],
    },
    shift: ['Day Shift', '09:00', '18:00'], lateRule: 'BY_MINUTE',
    people: [
      ['Mahesh Patil', 'm', 'Production Manager', 62000], ['Anjali Kulkarni', 'f', 'HR Manager', 54000],
      ['Nitin Jadhav', 'm', 'Quality Manager', 58000], ['Rohan Shinde', 'm', 'Sales Manager', 56000],
      ['Ganesh More', 'm', 'CNC Operator', 24000], ['Sachin Pawar', 'm', 'CNC Operator', 23000],
      ['Vaishali Gaikwad', 'f', 'Quality Inspector', 26000], ['Amol Kale', 'm', 'Welder', 21500],
      ['Pravin Bhosale', 'm', 'Machine Fitter', 22500], ['Snehal Chavan', 'f', 'Accountant', 32000],
      ['Yogesh Sawant', 'm', 'Store Keeper', 20500], ['Tushar Mane', 'm', 'Electrician', 23500],
      ['Rutuja Kadam', 'f', 'Sales Executive', 28000], ['Santosh Lokhande', 'm', 'Helper', 16500],
    ],
  },
  {
    name: 'Tapi Textiles', slug: 'tapi', owner: 'Hasmukh Patel', colour: '#7c2d12',
    address: '22 Demo Textile Market, Surat, Gujarat', branch: 'Surat Mill',
    modules: ['attendance', 'employee'], managers: 3,
    departments: {
      Weaving: [], Design: ['Design Manager', 'Textile Designer', 'Pattern Maker'],
      Office: ['Accounts Manager', 'Office Assistant', 'Dispatch Clerk'],
    },
    shift: ['Mill Shift', '08:30', '17:30'], lateRule: 'HALF_DAY',
    people: [
      ['Bhavesh Shah', 'm', 'Mill Manager', 60000], ['Kinjal Desai', 'f', 'Design Manager', 52000],
      ['Jignesh Mehta', 'm', 'Accounts Manager', 50000],
      ['Ramesh Solanki', 'm', 'Loom Operator', 19500], ['Dinesh Vasava', 'm', 'Loom Operator', 19000],
      ['Hetal Joshi', 'f', 'Textile Designer', 31000], ['Paresh Rana', 'm', 'Dyeing Technician', 23000],
      ['Mittal Trivedi', 'f', 'Pattern Maker', 24500], ['Kalpesh Chauhan', 'm', 'Maintenance Fitter', 22000],
      ['Nisha Parmar', 'f', 'Quality Checker', 18500], ['Vijay Rathod', 'm', 'Dispatch Clerk', 17500],
      ['Alpesh Gohil', 'm', 'Loom Operator', 19200], ['Dipti Panchal', 'f', 'Office Assistant', 20000],
    ],
  },
  {
    name: 'Nilgiri Fresh Foods', slug: 'nilgiri', owner: 'Lakshmi Subramanian', colour: '#14532d',
    address: '5 Demo Food Park, Coimbatore, Tamil Nadu', branch: 'Coimbatore Kitchen',
    modules: ['attendance', 'employee', 'crm'], managers: 3,
    departments: {
      Kitchen: [], Packing: ['Packing Supervisor', 'Packer'],
      Office: ['Operations Manager', 'Sales Manager', 'Accountant', 'Delivery Coordinator'],
    },
    shift: ['Early Shift', '07:00', '16:00'], lateRule: 'BY_MINUTE',
    people: [
      ['Karthik Raman', 'm', 'Operations Manager', 57000], ['Priya Venkatesan', 'f', 'Kitchen Manager', 55000],
      ['Arun Selvam', 'm', 'Sales Manager', 53000],
      ['Murugan Pandian', 'm', 'Head Cook', 34000], ['Selvi Arumugam', 'f', 'Cook', 21000],
      ['Senthil Kumaran', 'm', 'Cook', 20500], ['Deepa Natarajan', 'f', 'Food Technologist', 36000],
      ['Bala Krishnan', 'm', 'Packing Supervisor', 25000], ['Revathi Mohan', 'f', 'Packer', 16500],
      ['Dinakaran Siva', 'm', 'Packer', 16500], ['Meena Rajan', 'f', 'Accountant', 30000],
      ['Suresh Babu', 'm', 'Delivery Coordinator', 23500], ['Vignesh Ravi', 'm', 'Kitchen Helper', 15500],
    ],
  },
  {
    name: 'Charminar Softworks', slug: 'charminar', owner: 'Farida Begum', colour: '#312e81',
    address: '3rd Floor, Demo Tech Park, Hyderabad, Telangana', branch: 'Hyderabad Office',
    modules: ['attendance', 'employee', 'crm'], managers: 4,
    departments: {
      Engineering: [], Support: ['Support Manager', 'Support Engineer'],
      Office: ['HR Manager', 'Business Manager', 'Accountant', 'Business Analyst'],
    },
    shift: ['Office Hours', '10:00', '19:00'], lateRule: 'BY_MINUTE',
    people: [
      ['Srinivas Reddy', 'm', 'Engineering Manager', 145000], ['Ayesha Khan', 'f', 'HR Manager', 82000],
      ['Rahul Varma', 'm', 'Support Manager', 88000], ['Kavya Rao', 'f', 'Business Manager', 95000],
      ['Imran Siddiqui', 'm', 'Senior Developer', 98000], ['Swathi Naidu', 'f', 'Software Developer', 62000],
      ['Naveen Goud', 'm', 'Software Developer', 58000], ['Harika Chowdary', 'f', 'UI Designer', 56000],
      ['Abhinav Teja', 'm', 'Test Engineer', 48000], ['Zoya Ahmed', 'f', 'Business Analyst', 60000],
      ['Kiran Yadav', 'm', 'Support Engineer', 38000], ['Manoj Kumar', 'm', 'DevOps Engineer', 76000],
      ['Pavani Devi', 'f', 'Accountant', 42000], ['Rakesh Nayak', 'm', 'Support Engineer', 36000],
    ],
  },
  {
    name: 'Narmada Logistics', slug: 'narmada', owner: 'Rajendra Chouhan', colour: '#0f4c5c',
    address: 'Warehouse 7, Demo Transport Nagar, Indore, Madhya Pradesh', branch: 'Indore Warehouse',
    modules: ['attendance', 'employee'], managers: 3,
    departments: {
      Warehouse: [], Transport: ['Fleet Manager', 'Truck Driver', 'Route Planner'],
      Office: ['Accounts Manager', 'Billing Clerk', 'Customer Support'],
    },
    shift: ['Warehouse Shift', '09:30', '18:30'], lateRule: 'HALF_DAY',
    people: [
      ['Sanjay Tiwari', 'm', 'Warehouse Manager', 52000], ['Vikas Dubey', 'm', 'Fleet Manager', 50000],
      ['Shalini Verma', 'f', 'Accounts Manager', 48000],
      ['Mukesh Yadav', 'm', 'Truck Driver', 22000], ['Lokesh Meena', 'm', 'Truck Driver', 21500],
      ['Pooja Sharma', 'f', 'Billing Clerk', 21000], ['Anil Prajapati', 'm', 'Forklift Operator', 20000],
      ['Deepak Malviya', 'm', 'Loader', 15500], ['Ritu Pandey', 'f', 'Customer Support', 22500],
      ['Gopal Rajput', 'm', 'Loader', 15500], ['Ashok Kushwaha', 'm', 'Security Guard', 17000],
      ['Neelam Solanki', 'f', 'Inventory Clerk', 19500], ['Manish Patidar', 'm', 'Route Planner', 26000],
    ],
  },
];

const START = '2026-11-01';
const HOLIDAYS = [['2026-11-10', 'Diwali Padwa'], ['2026-12-25', 'Christmas']];
const photoFiles = await fs.readdir('demo/photos');
const photosLeft = {
  m: photoFiles.filter((f) => f.startsWith('m')),
  f: photoFiles.filter((f) => f.startsWith('f')),
};

const money = (value: number) => Math.round(value / 50) * 50;
const daysAgo = (days: number) => toMySqlUtcDatetime(new Date(Date.now() - days * 86_400_000));
const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const addMinutes = (time: string, minutes: number) => {
  const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

async function insert(conn: PoolConnection, table: string, row: Record<string, unknown>) {
  const [result] = await conn.query<ResultSetHeader>(`INSERT INTO ?? SET ?`, [table, row]);
  return result.insertId;
}

/** Saves a picture the way an upload would. */
async function savePicture(name: string, picture: Buffer) {
  await fs.mkdir(env.uploadDir, { recursive: true });
  await fs.writeFile(path.join(env.uploadDir, name), picture);
  return { path: `/uploads/${name}`, size: picture.length };
}

const drawLogo = (client: DemoClient) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">
        <rect width="240" height="240" rx="52" fill="${client.colour}"/>
        <path d="M40 168 L96 84 L128 132 L150 100 L200 168 Z" fill="#fff" opacity="0.18"/>
        <text x="120" y="158" font-family="Helvetica, Arial, sans-serif" font-size="112"
          font-weight="700" text-anchor="middle" fill="#fff">
          ${client.name.split(' ').slice(0, 2).map((word) => word[0]).join('')}</text>
      </svg>`
    )
  ).png().toBuffer();

/** Attendance from 1 November until now: mostly on time, sometimes late, early, half or away. */
async function addAttendance(
  conn: PoolConnection,
  tid: number,
  people: { id: number; n: number; joinedOn: string }[],
  shiftId: number,
  [, start, end]: DemoClient['shift'],
  leaveTypeIds: number[]
) {
  const now = new Date();
  const today = getLocalBusinessDate(now, TIMEZONE);
  const holidays = HOLIDAYS.map(([date]) => date);
  const rows: unknown[][] = [];

  for (let date = START, d = 0; date <= today; date = nextDay(date), d++) {
    if (new Date(`${date}T00:00Z`).getUTCDay() === 0 || holidays.includes(date)) continue;
    for (const { id, n, joinedOn } of people) {
      if (date < joinedOn) continue;
      const pick = (n * 13 + d * 7 + ((n * d) % 11) * 3) % 40;
      if (pick === 0) continue; // absent
      if (pick === 1 || pick === 2) {
        await insert(conn, 'leave_requests', {
          tenant_id: tid, employee_id: id, leave_type_id: leaveTypeIds[(n + d) % leaveTypeIds.length],
          start_date: date, end_date: date, total_days: 1,
          reason: ['Family function', 'Not feeling well', 'Personal work'][(n + d) % 3],
          approval_status: 'APPROVED',
        });
        continue;
      }
      const isLate = pick >= 3 && pick <= 5;
      const isHalf = pick === 6;
      const isEarly = pick === 7;
      const inTime = addMinutes(start, isLate ? 22 + n * 2 : ((n * 3 + d) % 14) - 8);
      const outTime = isHalf ? addMinutes(inTime, 215) : addMinutes(end, isEarly ? -55 : (n + d) % 18);
      const login = localToUtc(`${date}T${inTime}`, TIMEZONE);
      const logout = localToUtc(`${date}T${outTime}`, TIMEZONE);
      if (login > now) continue;
      // A forgotten check-out now and then, for a manager to correct.
      const hasLeft = logout <= now && !(pick === 8 && d % 5 === 0 && date >= '2026-12-01');
      const hours = hasLeft ? (logout.getTime() - login.getTime()) / 3_600_000 : 0;
      rows.push([
        tid, id, date, shiftId, toMySqlUtcDatetime(login), hasLeft ? toMySqlUtcDatetime(logout) : null,
        hours.toFixed(2), isHalf && hasLeft ? 'HALF_DAY' : 'PRESENT', isLate,
      ]);
    }
  }
  await conn.query(
    `INSERT INTO attendance_days
       (tenant_id, employee_id, attendance_date, shift_id, login_time, logout_time,
        working_hours, attendance_status, is_late)
     VALUES ?`,
    [rows]
  );
}

async function addSales(conn: PoolConnection, tid: number, userId: number, seed: number) {
  const stages = [['NEW', 10], ['QUALIFICATION', 25], ['PROPOSAL', 50], ['NEGOTIATION', 75], ['WON', 100], ['LOST', 0]];
  const leads = ['NEW', 'CONTACTED', 'PROPOSAL_SENT', 'DEMO_SCHEDULED', 'NEGOTIATION', 'CLOSED_WON'];
  for (let i = 0; i < 18; i++) {
    const [stage, probability] = stages[(i * seed + i) % 6];
    await insert(conn, 'crm_deals', {
      tenant_id: tid, deal_title: `Demo: Order ${i + 1}`, deal_value: 35_000 + ((i * 31 + seed) % 19) * 12_000,
      stage, probability, expected_close_date: daysAgo(-8 - i).slice(0, 10),
      assigned_to: userId, created_at: daysAgo((i * 17 + seed) % 150),
    });
  }
  for (let i = 0; i < 12; i++) {
    await insert(conn, 'crm_leads', {
      tenant_id: tid, company_name: `Demo Company ${i + 1}`, contact_person: `Demo contact ${i + 1}`,
      phone: `00000 333${String(i).padStart(2, '0')}`, source: ['Website', 'Referral', 'Exhibition'][i % 3],
      estimated_value: 20_000 + ((i * 23) % 13) * 9_000, status: leads[(i + seed) % 6],
      priority: ['LOW', 'MEDIUM', 'HIGH'][i % 3], assigned_to: userId, created_at: daysAgo(i * 7),
    });
  }
}

async function addClient(conn: PoolConnection, client: DemoClient, adminId: number, passwordHash: string) {
  const { tenantId: tid, roles } = await createTenant(
    conn,
    {
      businessName: client.name, slug: client.slug, status: 'ACTIVE', timezone: TIMEZONE,
      maxUsers: 25, maxManagers: 6, storageLimitMb: 1024,
    },
    adminId
  );
  for (const code of client.modules) {
    await insert(conn, 'tenant_modules', { tenant_id: tid, module_code: code, assigned_by: adminId });
  }
  const addLogin = async (fullName: string, email: string, role: string, scope: string) => {
    const id = await insert(conn, 'users', { full_name: fullName, email, password_hash: passwordHash });
    await insert(conn, 'memberships', {
      tenant_id: tid, user_id: id, role_id: roles[role], data_scope: scope, account_status: 'ACTIVE',
    });
    return id;
  };
  // ".example" addresses can never belong to a real person.
  const domain = `${client.slug}.example`;
  const ownerId = await addLogin(client.owner, `owner@${domain}`, 'Admin', 'ALL');
  await addLogin('Door Tablet', `kiosk@${domain}`, 'Kiosk', 'ALL');

  const logo = await savePicture(`demo-${client.slug}-logo.png`, await drawLogo(client));
  await insert(conn, 'business_settings', {
    tenant_id: tid, legal_name: `${client.name} (Demo) Pvt Ltd`, address: client.address,
    phone: '00000 00000', email: `accounts@${domain}`, website: `www.${domain}`,
    // Real numbers start with a state code from 01 to 38, so these belong to nobody.
    gstin: '00AAAAA0000A1Z0', pan: 'AAAAA0000A', tan: 'AAAA00000A',
    pf_code: 'DEMO/0000000/000', esi_code: '00-00-000000-000-0000',
    logo_path: logo.path, logo_size: logo.size,
    late_rule: client.lateRule, late_after_minutes: 15, early_rule: 'BY_MINUTE', early_after_minutes: 15,
    pf_percent: 12, pf_wage_limit: 25000, esi_percent: 0.75, esi_wage_limit: 21000,
    professional_tax: 200, professional_tax_from: 10000,
  });

  const branchId = await insert(conn, 'branches', {
    tenant_id: tid, branch_name: client.branch, address: client.address,
  });
  const [shiftName, start, end] = client.shift;
  const shiftId = await insert(conn, 'shifts', {
    tenant_id: tid, shift_name: shiftName, start_time: start, end_time: end, grace_minutes: 15,
  });
  await insert(conn, 'shifts', {
    tenant_id: tid, shift_name: 'Night Shift', start_time: '21:00', end_time: '06:00', grace_minutes: 15,
  });
  for (const [holiday_date, holiday_name] of HOLIDAYS) {
    await insert(conn, 'holidays', { tenant_id: tid, holiday_date, holiday_name });
  }
  const departmentIds: Record<string, number> = {};
  for (const name of Object.keys(client.departments)) {
    departmentIds[name] = await insert(conn, 'departments', {
      tenant_id: tid, department_name: name, department_code: name.slice(0, 3).toUpperCase(),
    });
  }

  const designationIds: Record<string, number> = {};
  const people: { id: number; n: number; joinedOn: string }[] = [];
  for (const [i, [name, photoKind, position, pay]] of client.people.entries()) {
    const n = i + 1;
    const isManager = i < client.managers;
    const code = String(n).padStart(2, '0');
    const department =
      Object.entries(client.departments).find(([, positions]) => positions.includes(position))?.[0] ??
      Object.keys(client.departments)[0];
    designationIds[position] ??= await insert(conn, 'designations', {
      tenant_id: tid, department_id: departmentIds[department], designation_name: position,
    });
    const email = `${name.toLowerCase().replace(' ', '.')}@${domain}`;
    const userId = await addLogin(name, email, isManager ? 'Manager' : 'Employee', isManager ? 'TEAM' : 'SELF');
    // The last person joined in the middle of November, so their first salary is a part of the month.
    const joinedOn = n === client.people.length ? '2026-11-16' : `202${3 + (n % 3)}-0${1 + (n % 9)}-15`;
    const id = await insert(conn, 'employees', {
      tenant_id: tid, user_id: userId, employee_code: `${client.slug.slice(0, 3).toUpperCase()}-${code}`,
      full_name: name, phone: `00000 010${code}`, branch_id: branchId, shift_id: shiftId,
      department_id: departmentIds[department], designation_id: designationIds[position],
      reporting_manager_id: isManager ? null : people[i % client.managers].id, joining_date: joinedOn,
    });
    people.push({ id, n, joinedOn });

    const file = photosLeft[photoKind].shift();
    const photo = file
      ? await savePicture(`demo-${client.slug}-${code}.jpg`, await fs.readFile(`demo/photos/${file}`))
      : null;
    await insert(conn, 'employee_profiles', {
      employee_id: id, tenant_id: tid, alternate_email: email, work_location: client.branch,
      date_of_birth: `19${80 + (n % 19)}-0${1 + (n % 9)}-1${n % 9}`,
      address: `${n} Demo Nagar, ${client.address.split(', ').slice(-2).join(', ')}`,
      profile_photo: photo?.path ?? null, profile_photo_size: photo?.size ?? null,
      // Real Aadhaar numbers never start with 0, so these belong to nobody.
      aadhaar_encrypted: encryptValue(Buffer.from(`0000000000${code}`)),
      pan_encrypted: encryptValue(Buffer.from(`AAAAA00${code}A`)),
    });
    await insert(conn, 'employee_emergency_contacts', {
      tenant_id: tid, employee_id: id, contact_name: `Family of ${name.split(' ')[0]}`,
      relationship: 'Family', phone: `00000 020${code}`,
    });
    await insert(conn, 'salaries', {
      employee_id: id, tenant_id: tid, basic: money(pay * 0.5), hra: money(pay * 0.2),
      allowance: pay - money(pay * 0.5) - money(pay * 0.2), income_tax: pay >= 110000 ? 9500 : 0,
      uan: `0000000000${code}`,
    });
  }

  const [leaveTypes] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM leave_types WHERE tenant_id = ? ORDER BY id`,
    [tid]
  );
  const leaveTypeIds = leaveTypes.map((type) => Number(type.id));
  await conn.query(
    `INSERT INTO leave_balances (tenant_id, employee_id, leave_type_id, leave_year, allotted)
     SELECT e.tenant_id, e.id, l.id, 2026, l.annual_quota
     FROM employees e JOIN leave_types l ON l.tenant_id = e.tenant_id WHERE e.tenant_id = ?`,
    [tid]
  );
  await addAttendance(conn, tid, people, shiftId, client.shift, leaveTypeIds);

  const staff = people.slice(client.managers);
  const advances: [number, number, number, string, string][] = [
    [0, 10000, 2500, '2026-10-20', 'School fees'], [3, 6000, 3000, '2026-11-12', 'Medical'],
    [6, 5000, 5000, '2026-12-08', 'Travel home'],
  ];
  for (const [who, amount, monthly_deduction, given_on, note] of advances) {
    await insert(conn, 'salary_advances', {
      tenant_id: tid, employee_id: staff[who].id, amount, monthly_deduction, given_on, note,
      created_by: ownerId,
    });
  }
  for (const [who, pay_month, label, amount] of [
    [1, '2026-11-01', 'Diwali bonus', 3000], [2, '2026-12-01', 'Good work bonus', 1500],
    [4, '2026-12-01', 'Lost ID card', -200],
  ] as const) {
    await insert(conn, 'salary_extras', { tenant_id: tid, employee_id: staff[who].id, pay_month, label, amount });
  }
  if (client.modules.includes('crm')) await addSales(conn, tid, ownerId, client.name.length % 5);

  // Closed by the real payroll code, so November looks exactly as a client would leave it.
  const lastDay = monthDates('2026-11').at(-1)!;
  if (lastDay < getLocalBusinessDate(new Date(), TIMEZONE)) {
    await closeMonth(conn, { tenantId: tid, timezone: TIMEZONE }, ownerId, '2026-11');
  }
}

const [admin] = await queryRows<RowDataPacket[]>(
  `SELECT id FROM users WHERE is_platform_admin = TRUE ORDER BY id LIMIT 1`
);
const passwordHash = await bcrypt.hash(PASSWORD, 10);
for (const client of CLIENTS) {
  const existing = await queryRows<RowDataPacket[]>(`SELECT id FROM tenants WHERE slug = ?`, [client.slug]);
  if (existing.length > 0) {
    console.log(`${client.name} is already there`);
    continue;
  }
  await withTransaction((conn) => addClient(conn, client, admin.id, passwordHash));
  console.log(`Added ${client.name}: ${client.managers} managers, ${client.people.length - client.managers} employees`);
}
await pool.end();
