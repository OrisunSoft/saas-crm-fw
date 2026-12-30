import crypto from 'crypto';
import { env } from '../config/env.js';

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateRandomToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('hex');
}

/**
 * Encrypts private data (face templates, ID numbers) with AES-256-GCM before it is stored.
 */
export function encryptValue(plain: Buffer): Buffer {
  const key = Buffer.from(env.faceEncryptionKey.slice(0, 64), 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

export function decryptValue(payload: Buffer): Buffer {
  const key = Buffer.from(env.faceEncryptionKey.slice(0, 64), 'hex');
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const encrypted = payload.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

/** Shows only the last 4 characters, like XXXX1234. */
export function maskId(encrypted: Buffer | null): string | null {
  if (!encrypted) return null;
  const value = decryptValue(encrypted).toString();
  return value.slice(-4).padStart(value.length, 'X');
}
