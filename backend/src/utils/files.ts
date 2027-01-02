import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows } from '../config/db.js';
import { env } from '../config/env.js';

let filesTableReady = false;
async function ensureUploadedFilesTable(): Promise<void> {
  if (filesTableReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS uploaded_files (
      file_name VARCHAR(255) PRIMARY KEY,
      mime_type VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
      file_data LONGBLOB NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  filesTableReady = true;
}

export async function saveFileToDb(fileName: string, mimeType: string, data: Buffer): Promise<void> {
  await ensureUploadedFilesTable();
  await execSql(
    `INSERT INTO uploaded_files (file_name, mime_type, file_data)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE mime_type = VALUES(mime_type), file_data = VALUES(file_data)`,
    [path.basename(fileName), mimeType || 'application/octet-stream', data]
  );
}

const HOUR = 60 * 60 * 1000;
const SHOW_IN_BROWSER = ['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.webm', '.mp3', '.m4a', '.wav', '.ogg'];

function sign(filePath: string, expires: number): string {
  return crypto
    .createHmac('sha256', env.jwt.accessSecret)
    .update(`file:${filePath}:${expires}`)
    .digest('hex');
}

/** Turns a stored path into a link that works for one to two hours. */
export function signedFileUrl(filePath: string | null): string | null {
  if (!filePath) return null;
  // The same link for a whole hour lets the browser cache photos.
  const expires = Math.ceil(Date.now() / HOUR) * HOUR + HOUR;
  return `${filePath}?expires=${expires}&signature=${sign(filePath, expires)}`;
}

function requireSignature(req: Request, res: Response, next: NextFunction): void {
  const expires = Number(req.query.expires);
  const given = Buffer.from(String(req.query.signature ?? ''));
  const wanted = Buffer.from(sign(req.baseUrl + req.path, expires));
  const valid = given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
  if (!valid || expires < Date.now()) {
    res.status(403).json({ error: 'This file link has expired. Open the page again.' });
    return;
  }
  next();
}

export const serveUploads = [
  requireSignature,
  express.static(env.uploadDir, {
    setHeaders: (res, filePath) => {
      // A file never changes under its name, and its link is only valid for this long.
      res.setHeader('Cache-Control', 'private, max-age=3600, immutable');
      // Uploaded web pages must never run on our own address.
      const shown = SHOW_IN_BROWSER.includes(path.extname(filePath).toLowerCase());
      if (!shown) res.setHeader('Content-Disposition', 'attachment');
    },
  }),
  async (req: Request, res: Response) => {
    try {
      await ensureUploadedFilesTable();
      const name = path.basename(req.path);
      const [row] = await queryRows<RowDataPacket[]>(
        `SELECT mime_type, file_data FROM uploaded_files WHERE file_name = ? LIMIT 1`,
        [name]
      );
      if (row?.file_data) {
        res.setHeader('Cache-Control', 'private, max-age=3600, immutable');
        const shown = SHOW_IN_BROWSER.includes(path.extname(name).toLowerCase());
        if (!shown) res.setHeader('Content-Disposition', 'attachment');
        res.type(String(row.mime_type || 'application/octet-stream')).send(row.file_data);
        return;
      }
    } catch {
      // fall through to 404
    }
    res.status(404).json({ error: 'File not found on server' });
  },
];
