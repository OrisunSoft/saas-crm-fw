# CLAUDE.md — PTS-SAAS Automated Setup & Architecture Guide

When you open this repository on a new machine, follow these exact steps to set up, restore the database, configure environment variables, and run the full **PTS-SAAS** platform (React + Vite frontend, Node.js + Express backend, MariaDB/MySQL database).

---

## 1. Tech Stack & Folder Structure
- **Frontend:** `/frontend` — React (Vite) + TypeScript + Tailwind CSS + Lucide Icons
- **Backend:** `/backend` — Node.js + Express + TypeScript + `mysql2` + Zod
- **Database:** `/database/saas_master_full_dump.sql` (complete schema + seeded tenants, 26+ employees, attendance, CRM leads/deals/invoices, and `platform_settings`)
- **Base Schema Reference:** `/saas_master_schema.sql` (do NOT break composite foreign keys containing `tenant_id` or generated columns)

---

## 2. Step-by-Step Setup Instructions for AI / Developer

### Step 1: Install Dependencies
Run from the repository root:
```bash
npm install
npm --prefix backend install
npm --prefix frontend install
```

### Step 2: Restore the MariaDB / MySQL Database
Ensure MariaDB (10.6+ / 13.1+) or MySQL (8.0.16+) is running locally (default credentials used in dev: user `root`, password `root1234`, port `3306`).

1. Create the database:
   ```sql
   CREATE DATABASE IF NOT EXISTS saas_master CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
2. Import the complete dump (`database/saas_master_full_dump.sql`):
   - **Linux/macOS:**
     ```bash
     mysql -u root -proot1234 saas_master < database/saas_master_full_dump.sql
     ```
   - **Windows PowerShell:**
     ```powershell
     Get-Content database\saas_master_full_dump.sql | mysql -u root -proot1234 saas_master
     ```
   *(If `mysql` is not in PATH on Windows, use `"C:\Program Files\MariaDB 13.1\bin\mysql.exe"`.)*

### Step 3: Configure `backend/.env`
Copy `backend/.env.example` to `backend/.env` (or copy the existing `backend/.env` from the original machine if available):
```bash
cp backend/.env.example backend/.env
```
Required variables in `backend/.env`:
- `PORT=4000`
- `FRONTEND_URL=http://localhost:5173`
- `DB_HOST=127.0.0.1`
- `DB_PORT=3306`
- `DB_USER=root`
- `DB_PASSWORD=root1234`
- `DB_NAME=saas_master`
- `JWT_ACCESS_SECRET` (long random string)
- `FACE_ENCRYPTION_KEY` (64-char hex key — **must match** the original machine if decrypting existing `platform_settings` NVIDIA key or `face_profiles`)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` (optional for SMTP mail)
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=http://localhost:4000/api/crm/mail/oauth/google/callback` (optional for Gmail OAuth CRM Mail)

### Step 4: Build & Verify Compilation
```bash
npm --prefix backend run build
npm --prefix frontend run build
```
Both must exit with code `0`.

### Step 5: Run Development Servers
Start backend (`http://localhost:4000`) and frontend (`http://localhost:5173`) in two terminals:
```bash
npm --prefix backend run dev
npm --prefix frontend run dev
```

---

## 3. Key Features & Architecture Rules
1. **Strict Multi-Tenant Isolation:** Every business query scopes by `tenant_id` from JWT/session (`req.tenant.tenantId`), never from request body/params.
2. **Module Gating & RBAC:** Enforced on both Express middleware and React navigation via `tenant_modules`, `roles`, `permissions`, `role_permissions`, and `memberships.data_scope` (`ALL`, `BRANCH`, `TEAM`, `SELF`).
3. **UTC Storage / Local Display:** All `DATETIME` values are stored in UTC in MariaDB and converted to `tenants.timezone` (default `Asia/Kolkata`).
4. **AI Assistant & Super Admin NVIDIA Key:**
   - Super Admin (`/admin/login` -> `/super-admin`) can save/test an **NVIDIA NIM API Key** (`platform_settings`).
   - Workspace AI Chatbot (`/api/ai/ask`, `/api/ai/tts`) enforces strict RBAC + `dataScope` + module gating, supports **English, Hindi, Marathi, Gujarati** (plus Hinglish/Minglish/Gujlish), phonetic Indic-to-Latin name matching, localized Indian rupee/date speech, and inline SVG charts.
   - Works with either the configured NVIDIA NIM model or the built-in **RBAC Local RAG** fallback when no NVIDIA key is set.
