import bcrypt from 'bcryptjs';
import { withTransaction } from '../config/db.js';

/** Sets a new password and signs the person out on every device. */
export async function setPassword(userId: number, password: string): Promise<void> {
  const hash = await bcrypt.hash(password, 10);
  await withTransaction(async (conn) => {
    await conn.query(`UPDATE users SET password_hash = ? WHERE id = ?`, [hash, userId]);
    await conn.query(
      `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP()
       WHERE user_id = ? AND revoked_at IS NULL`,
      [userId]
    );
  });
}
