import 'express-async-errors';
import http from 'node:http';
import express, { NextFunction, Request, Response } from 'express';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import authRoutes from './routes/auth.routes.js';
import superAdminRoutes from './routes/superAdmin.routes.js';
import coreRoutes from './routes/core.routes.js';
import employeeRoutes from './routes/employee.routes.js';
import attendanceRoutes from './routes/attendance.routes.js';
import faceRoutes from './routes/face.routes.js';
import payrollRoutes from './routes/payroll.routes.js';
import businessRoutes from './routes/business.routes.js';
import biometricRoutes from './routes/biometric.routes.js';
import crmRoutes from './routes/crm.routes.js';
import crmMailRoutes from './routes/crmMail.routes.js';
import chatRoutes from './routes/chat.routes.js';
import aiChatRoutes from './routes/aiChat.routes.js';
import activityTrackerRoutes from './routes/activityTracker.routes.js';
import recycleBinRoutes from './routes/recycleBin.routes.js';
import automationsRoutes from './routes/automations.routes.js';
import { runAllEnabledAutomations } from './utils/automationEngine.js';
import { trackActivity } from './middleware/activity.js';
import { serveUploads } from './utils/files.js';
import { sendReminders } from './utils/notify.js';
import { FaceError } from './utils/face.js';
import { LimitError } from './utils/limits.js';
import { startLive } from './utils/live.js';
import { PayrollError } from './utils/payrollMonth.js';
import { ensureUserTenantIsolation } from './utils/tenantUsers.js';

const app = express();
app.set('trust proxy', env.trustProxy);

const allowedOrigins = env.frontendUrl
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: allowedOrigins.length <= 1 ? allowedOrigins[0] || env.frontendUrl : allowedOrigins,
    credentials: true,
  })
);
// Lists shrink to about a tenth. Photos and PDFs are small already and are left as they are.
app.use(compression());
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());
app.use('/uploads', serveUploads);
app.use(trackActivity);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', utcTime: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/core', coreRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/attendance/face', faceRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/business', businessRoutes);
app.use('/api/biometric', biometricRoutes);
app.use('/api/crm/mail', crmMailRoutes);
app.use('/api/crm', crmRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/ai', aiChatRoutes);
app.use('/api/activity-tracker', activityTrackerRoutes);
app.use('/api/recycle-bin', recycleBinRoutes);
app.use('/api/automations', automationsRoutes);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if ([LimitError, FaceError, PayrollError].some((type) => err instanceof type)) {
    res.status(400).json({ error: err.message });
    return;
  }
  if ('code' in err && err.code === 'ER_DUP_ENTRY') {
    const msg = String(err.message || '').toLowerCase();
    const friendly = msg.includes('employee_code')
      ? 'Employee code already exists in your company'
      : msg.includes('email')
        ? 'Email already exists in this workspace'
        : msg.includes('user_id')
          ? 'This login is already linked to an employee in your company'
          : 'This record already exists';
    res.status(409).json({ error: friendly });
    return;
  }
  if ('code' in err && err.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'This file is too large. The limit is 15 MB.' });
    return;
  }
  // Express marks its own request errors, such as broken JSON, as safe to show.
  if ('expose' in err && err.expose && 'status' in err) {
    res.status(Number(err.status)).json({ error: err.message });
    return;
  }
  console.error('Unhandled error:', err);
  // Database messages can name tables and values, so visitors must not see them.
  res.status(500).json({ error: env.isProduction ? 'Something went wrong' : err.message });
});

const REMINDER_INTERVAL = 15 * 60 * 1000;
const remind = () => {
  sendReminders().catch((err) => console.error('Reminder error:', err));
  runAllEnabledAutomations().catch((err) => console.error('Automation error:', err));
};

const server = app.listen(env.port, env.host, () => {
  console.log(`SaaS Backend running on http://${env.host}:${env.port}`);
  void ensureUserTenantIsolation();
  void remind();
  setInterval(remind, REMINDER_INTERVAL);
});
startLive(server);

// Forward http://localhost:5050/api/auth/google/callback -> backend OAuth callback if configured on port 5050
if (env.googleOAuth.redirectUri.includes(':5050/')) {
  const oauthBridge = http.createServer((req, res) => {
    const query = req.url?.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    res.writeHead(302, {
      Location: `http://localhost:${env.port}/api/crm/mail/oauth/google/callback${query}`,
    });
    res.end();
  });
  oauthBridge.on('error', () => {});
  oauthBridge.listen(5050, '127.0.0.1', () => {
    console.log('Google OAuth redirect bridge listening on http://localhost:5050');
  });
}
