# PTS-SAAS Setup Guide (Multi-Machine / Claude Code Ready)

## 1. Prerequisites
- **Node.js 20+**
- **MariaDB 10.6+ / 13.1+** or **MySQL 8.0.16+**

## 2. Restore the Full Database
The complete database dump (schema + all seeded tenants, employees, attendance, CRM leads/deals/invoices, and `platform_settings`) is in:
`database/saas_master_full_dump.sql`

Run in MySQL/MariaDB:
```sql
CREATE DATABASE IF NOT EXISTS saas_master CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```
Then import the dump:
```bash
mysql -u root -proot1234 saas_master < database/saas_master_full_dump.sql
```

## 3. Configure Environment Variables
Copy `backend/.env.example` to `backend/.env` and fill in your secrets (`DB_PASSWORD`, `JWT_ACCESS_SECRET`, `FACE_ENCRYPTION_KEY`, `SMTP_*`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).
> **Note:** Real `.env` files are excluded from Git for security (GitHub Push Protection blocks OAuth/API secrets). Copy your local `backend/.env` securely to the new machine if needed.

## 4. Install Dependencies & Run
```bash
npm install
npm --prefix backend install
npm --prefix frontend install

# Development (two terminals)
npm --prefix backend run dev
npm --prefix frontend run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:4000`

## 5. AI Chatbot & NVIDIA Key
- Sign in as **Platform Super Admin** (`/admin/login` -> `/super-admin`).
- In the **NVIDIA AI Chatbot Key & RAG Engine** card, paste your `nvapi-...` key and click **Save AI Settings**.
- Without an NVIDIA key, the workspace AI assistant automatically uses the built-in **RBAC Local RAG** engine with English, Hindi, Marathi, Gujarati, charts, and audio output.
