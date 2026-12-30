import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

const { host, port, user, password, from } = env.smtp;

const transport = host
  ? nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      // Never send a reset link over an unencrypted connection on a real server.
      requireTLS: env.isProduction,
      auth: user ? { user, pass: password } : undefined,
    })
  : null;

export const mailReady = transport !== null;

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  await transport?.sendMail({ from, to, subject, text });
}
