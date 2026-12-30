# Free 6+ Month Cloud Hosting Guide ($0 Cost, No Credit Card Required)

This stack keeps your app online 24/7 over HTTPS for **6+ months at $0** without requiring a credit card:

- **Database:** [TiDB Cloud Serverless](https://tidbcloud.com/) — **5 GB Free** (MySQL 8 / MariaDB compatible, TLS enabled, **no credit card**)
- **Backend API:** [Render Free Web Service](https://render.com/) (or [Koyeb Free](https://www.koyeb.com/)) — **no credit card**
  - *Speed Tip:* Add a free 5-minute HTTP monitor on [UptimeRobot](https://uptimerobot.com/) pointing to `https://YOUR_BACKEND.onrender.com/api/health` so the backend stays warm and fast 24/7.
- **Frontend:** [Netlify](https://www.netlify.com/) — **100 GB/month Free Global CDN**, automatic HTTPS, **no credit card**

---

## Step 1: Create Free Database (TiDB Cloud Serverless)

1. Sign up free at **https://tidbcloud.com/** (GitHub/Google login, no card).
2. Click **Create Cluster** → choose **Serverless** (Free Tier, AWS Singapore or Mumbai region for lowest latency in India).
3. Click **Connect** → **Generate Password** and copy:
   - `DB_HOST` (e.g. `gateway01.ap-south-1.prod.aws.tidbcloud.com`)
   - `DB_PORT` (`4000`)
   - `DB_USER` (e.g. `2abcXYZ.root`)
   - `DB_PASSWORD`
4. Create database `saas_master` in the TiDB SQL Editor (or CLI):
   ```sql
   CREATE DATABASE IF NOT EXISTS saas_master;
   ```
5. Import your schema/data (either run `backend/sql/` schema + seed scripts against TiDB, or import your local `mysqldump` file using TiDB's **Import** / `mysql` client).

---

## Step 2: Deploy Backend (Render Free Tier)

1. Push your latest GitHub changes to `https://github.com/beast177/PTS-SAAS`.
2. Sign up free at **https://render.com/** with GitHub (no card).
3. Click **New +** → **Blueprint** (or **Web Service**) and select `beast177/PTS-SAAS` (`render.yaml` is already configured).
4. Set these Environment Variables in Render:
   - `NODE_ENV` = `production`
   - `HOST` = `0.0.0.0`
   - `TRUST_PROXY` = `1`
   - `DB_SSL` = `true`
   - `DB_HOST` = *(your TiDB host)*
   - `DB_PORT` = `4000`
   - `DB_USER` = *(your TiDB user)*
   - `DB_PASSWORD` = *(your TiDB password)*
   - `DB_NAME` = `saas_master`
   - `JWT_ACCESS_SECRET` = *(any 32+ random characters)*
   - `FACE_ENCRYPTION_KEY` = *(64 hex characters `0-9a-f`)*
   - `FRONTEND_URL` = `https://YOUR_SITE.netlify.app`
5. Once live, copy your Render URL (e.g. `https://pts-saas-backend.onrender.com`) and test `https://pts-saas-backend.onrender.com/api/health`.

---

## Step 3: Deploy Frontend (Netlify Free Tier)

1. Update the backend URL in `netlify.toml` (lines 10 & 16) if your Render URL is different from `https://pts-saas-backend.onrender.com`, and push to GitHub.
2. Sign up free at **https://app.netlify.com/** with GitHub (no card).
3. Click **Add new site** → **Import an existing project** → select `beast177/PTS-SAAS`.
4. Netlify will automatically read `netlify.toml` (`base = "frontend"`, `command = "npm ci && npm run build"`, `publish = "dist"`).
5. Click **Deploy site**!
   - All `/api/*` and `/uploads/*` requests are proxied first-party by Netlify to your Render backend, so login cookies, face kiosk camera, and live GPS tracking work seamlessly over HTTPS.

---

## Step 4: Keep Backend Fast 24/7 (Free)

1. Sign up free at **https://uptimerobot.com/** (no card).
2. Add an **HTTP(s)** monitor for `https://YOUR_BACKEND.onrender.com/api/health` every **5 minutes**.
3. This prevents Render's free-tier sleep so response speed stays fast all day.
