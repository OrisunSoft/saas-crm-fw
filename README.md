# NexusOps — Multi-Tenant Modular SaaS Platform

Decoupled **React (Vite + TypeScript + Tailwind CSS)** frontend and **Node.js + Express + TypeScript + MySQL 8.0.16+** backend built strictly against `saas_master_schema.sql`.

## Modules Included
- **Super Admin Portal (`/super-admin`)**: Own menu with Dashboard, Clients, Storage, Renewals, Client Login Logs, Super Admin Logs, Client Passwords and My Password. Tenant lifecycle (`TRIAL`, `ACTIVE`, `SUSPENDED`, `CLOSED`), module provisioning (`core`, `attendance`, `employee`, `crm`) with optional `expires_at`, user caps (`max_users`), and platform `audit_logs` / `login_logs`.
- **Core Workspace**: Branches, Departments, Designations, Shifts (including night shifts), Users & Memberships, RBAC permission matrix, Notifications Center, Global Search, and Multi-Workspace Switcher.
- **Managers and Team Chat**: a login for each manager with own feature ticks, and a live chat between managers and the main account.
- **Attendance Management (`attendance`)**: Web/GPS check-in with live session timer & heartbeat, Muster Roll with Excel export, Raw Punch Logs & Unmapped Biometric PIN reconciliation, Geofences & eSSL Biometric Devices, `POST /api/biometric/essl/push` for machine punches (secret key per machine, straight into the register), Regularizations, Leave Types/Balances/Requests, and Holidays.
- **Employee Management (`employee`)**: Directory (including non-login staff), Tabbed Profile (Overview, KYC Vault with upload & verify workflow, Emergency Contacts, immutable Status History).
- **CRM (`crm`)**: Drag-and-drop 7-stage Leads Kanban + List + Activity Drawer + One-Click Convert to Client, Clients, 6-stage Deals Pipeline, Services & Itemized Proposals (with printable PDF), Projects & Tasks, Meetings, Support Tickets, GST Invoices & Payments (with stored `balance_due` & printable PDF), and Documents.

## Two separate sign-ins
| Who | Address | What they do |
|---|---|---|
| Super Admin | `/admin/login` | Plans, modules, limits, storage, usage, renewals, logs, stop or start a client, change a client's password (asks for their own password again), change their own password |
| Client | `/login` | Uses only the modules in their plan |

- `employee`, `attendance` and `crm` are sold separately, each with its own end date.
- Each client has a limit for logins, manager logins and file storage. The Storage page shows it as
  five blocks of 1 GB. Only uploaded files count, the database size is an estimate.
- Theatre View (`/attendance/overview`) shows one seat per employee for a day.

## Setup Instructions

1. **Create the MySQL 8.0.16+ database**:
   ```bash
   mysql -u root -p < saas_master_schema.sql
   ```

2. **Configure Backend Environment**:
   ```bash
   cp backend/.env.example backend/.env
   # Set DB_USER, DB_PASSWORD, JWT_ACCESS_SECRET and FACE_ENCRYPTION_KEY in backend/.env
   # Make each of the two keys with: openssl rand -hex 32
   ```

3. **Install Dependencies & Seed Demo Data**:
   ```bash
   npm install
   npm --prefix backend install
   npm --prefix frontend install
   npm run seed
   ```

4. **Upgrade an older database** (a new one already has these changes):
   ```bash
   mysql -u root -p saas_master < migrations/001_plan_limits.sql
   ```
   ```bash
   mysql -u root -p saas_master < migrations/002_ids_photos_usage.sql
   ```
   ```bash
   mysql -u root -p saas_master < migrations/003_device_keys.sql
   ```
   ```bash
   mysql -u root -p saas_master < migrations/004_kiosk_payroll.sql
   ```
   ```bash
   mysql -u root -p saas_master < migrations/005_managers_chat.sql
   ```

5. **Optional demo data.** Run them in this order. Each one is safe to run again:

   | Command | What it adds |
   |---|---|
   | `npm --prefix backend run seed:demo-staff` | 25 employees for Acme |
   | `npm --prefix backend run seed:demo-sales` | Deals and leads for Acme |
   | `npm --prefix backend run seed:demo-clients` | 5 clients with managers, staff, photos and salaries |
   | `npm --prefix backend run seed:demo-sections` | Punches, requests, documents, all of CRM and module end dates for these clients, 3 managers for Acme, chat messages |
   | `npm --prefix backend run seed:demo-today` | Today's attendance with late, early, leave and absent. Run it on any working day after 10:30 |

   All names and numbers are made up. The photos are stock pictures for local demos only, see
   `backend/demo/photos/CREDITS.md`.

6. **Run Development Servers**:
   ```bash
   npm run dev
   ```
   - Backend API: `http://localhost:4000`
   - Frontend SPA: `http://localhost:5173`

## Everyday use
- **Aa** at the top changes the text size (100 to 150%) and the language (English, Hindi, Marathi).
  Texts are in `frontend/src/lib/translations.ts`. The check below fails if one is missing.
- **Managers**: create a login for a manager and tick the features they can see. Each manager has own
  ticks, so a change never touches another manager.
- **Team Chat**: one chat for the whole team and private chats. Type `@` to tag a person. People delete
  their own messages, the main account deletes any message in its chats. The text is really erased.
  Private chats between two managers are not visible to the main account.
- **Logins & Access**: create staff logins, choose what each shared role may do, copy the password.
- **Change Log**: every change by managers and staff.
- **Business Settings**: logo, business details, late and early rules, tax rates.
- **Notifications**: requests, decisions, payslips, new CRM work. Reminders for overdue invoices,
  follow-ups and tasks are checked every hour. They are shown inside the app only.

## Face check-in and kiosk
1. A manager opens **Face Registration** and takes the photos. The person must agree first.
2. Sign in on the tablet with a login that has the **Kiosk** role. It can open nothing else.
3. The person chooses Check In or Check Out and turns their head when asked.

- A phone or tablet camera works only on `https://` (or on `localhost`).
- Everything runs on this server with the models in `backend/models`. No photo is sent elsewhere.
- Face data is saved encrypted. The head turn stops a still photo, but a video or an animated photo
  can still pass. Keep the tablet where a manager can see it.
  This is not a certified security product.

## Payroll
- Needs both the `attendance` and `employee` modules.
- Pay comes from salary, paid days, late and early rules, taxes, advances and extra amounts.
- **Close month** fixes the payslips. After that, the attendance of that month cannot change them.
- **Payslip PDF** opens the print window. Choose "Save as PDF" there.
- Ask an accountant to check the rates in Business Settings. Overtime pay is not worked out.

## Checks
```bash
npm --prefix backend run check
```
```bash
npm --prefix frontend run check
```

## Attendance machines
1. Open **Geofences & Devices** and add the machine, or press **Create key** on an old one.
2. Copy the key. It is shown only once.
3. Send punches with the key in the `X-Device-Key` header:
```json
{
  "serialNumber": "ESSL-PUNE-001",
  "punches": [
    { "devicePin": "7", "punchedAt": "2026-12-23T09:30:00+05:30", "punchType": "IN" }
  ]
}
```
- `punchedAt` must end in `Z` or an offset such as `+05:30`. `punchType` is optional.
- This is our own format. A machine that cannot send it needs a small bridge program.
- A day runs from first to last punch. A night shift stays on the date it started.
- A day corrected by a manager is never changed by a machine.
- Sending the same punches again changes nothing.

## Going live
Set these in `backend/.env`. The server does not start in production while one is missing or an example:

| Setting | Value |
|---|---|
| `NODE_ENV` | `production` |
| `JWT_ACCESS_SECRET` | `openssl rand -hex 32` |
| `FACE_ENCRYPTION_KEY` | `openssl rand -hex 32`, set once before real data is saved |
| `DB_PASSWORD` | the database password |
| `FRONTEND_URL` | the public address, starting with `https://` |

- `TRUST_PROXY=1` when one web server stands in front. Otherwise all visitors share one sign-in limit.
- The web server in front must pass on WebSocket connections for `/api/chat/live`, or the chat is not live.
  Run one backend process: live connections are kept in its memory.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` turn on password reset emails.
- **Do not take the demo database live.** Its passwords are printed below. Start from a new database.
- Create the first Super Admin. In production this adds no demo data:
  ```bash
  ADMIN_EMAIL=you@company.com ADMIN_PASSWORD='12 or more characters' npm run seed
  ```

## Keep safe
- Never change `FACE_ENCRYPTION_KEY` once Aadhaar or PAN numbers are saved.
- After 10 wrong passwords, a login waits 15 minutes.
- Back up `FACE_ENCRYPTION_KEY` from `backend/.env`. Without it, saved Aadhaar and PAN numbers cannot be read.
- Links to uploaded files are signed and stop working after 1 to 2 hours.

## Seeded Demo Credentials
- **Platform Super Admin**: `superadmin@nexusops.in` / `SuperAdmin@123`
- **Demo Tenant Owner (`Acme Precision Pvt Ltd`)**: `owner@acmeprecision.in` / `Demo@1234`
- **Acme managers**: `meera.iyer@acme.example`, `karan.mehta@acme.example`, `vikram.patil@acme.example` / `Demo@1234`
- **Other demo clients**: `owner@sahyadri.example`, also `tapi`, `nilgiri`, `charminar`, `narmada` / `Demo@1234`
- **Their managers and staff**: `first.last@sahyadri.example`, **kiosk**: `kiosk@sahyadri.example` / `Demo@1234`
