import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { env } from '../config/env.js';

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
];
