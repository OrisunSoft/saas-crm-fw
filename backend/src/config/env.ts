import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

// A server where NODE_ENV was forgotten gets the strict rules.
const nodeEnv = process.env.NODE_ENV || 'production';

export const env = {
  port: Number(process.env.PORT || 4000),
  // Only this computer can connect. Put a web server with HTTPS in front of it.
  host: process.env.HOST || '127.0.0.1',
  // How many proxies stand in front, so the real visitor address is used.
  trustProxy: Number(process.env.TRUST_PROXY || 0),
  isProduction: nodeEnv === 'production',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'saas_master',
    ssl: process.env.DB_SSL === 'true' || process.env.DB_SSL === '1',
  },
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || '',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '12h',
    refreshExpiresDays: Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 30),
  },
  faceEncryptionKey: process.env.FACE_ENCRYPTION_KEY || '',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER || '',
    password: process.env.SMTP_PASSWORD || '',
    from: process.env.MAIL_FROM || process.env.SMTP_USER || '',
  },
  googleOAuth: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || '',
  },
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads'),
};

const problems: string[] = [];
if (env.jwt.accessSecret.length < 32) problems.push('JWT_ACCESS_SECRET needs 32 characters or more');
if (!/^[0-9a-f]{64}$/i.test(env.faceEncryptionKey)) {
  problems.push('FACE_ENCRYPTION_KEY must be 64 characters of 0-9 and a-f');
}
if (env.isProduction) {
  // These examples are public, so anyone could use them to sign in or read ID numbers.
  if (env.jwt.accessSecret.includes('change-')) problems.push('JWT_ACCESS_SECRET is still the example');
  if (env.faceEncryptionKey.startsWith('0123456789abcdef')) {
    problems.push('FACE_ENCRYPTION_KEY is still the example');
  }
  if (!env.db.password) problems.push('DB_PASSWORD is empty');
  if (!env.frontendUrl.startsWith('https://')) problems.push('FRONTEND_URL must start with https://');
}
if (problems.length > 0) {
  throw new Error(`Fix these settings in backend/.env:\n- ${problems.join('\n- ')}`);
}
