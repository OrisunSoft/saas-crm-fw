import fs from 'fs/promises';
import path from 'path';
import { RowDataPacket } from 'mysql2/promise';
import { execSql, pool, queryRows } from '../config/db.js';

const FEMALE_FIRST_NAMES = new Set([
  'meera', 'kavita', 'ananya', 'pooja', 'ritu', 'lakshmi', 'gita', 'priya',
  'neha', 'sneha', 'divya', 'asha', 'sunita', 'rekha', 'shalini', 'swati',
  'radha', 'nisha', 'seema', 'geeta', 'shreya', 'komal', 'kiran', 'anjali',
  'suman', 'pallavi', 'archana', 'bhavna', 'jyoti', 'manisha', 'nandini', 'sapna',
]);

async function run() {
  const photosDir = path.resolve('demo/photos');
  const uploadsDir = path.resolve('uploads');
  await fs.mkdir(uploadsDir, { recursive: true });

  const rows = await queryRows<RowDataPacket[]>(`
    SELECT e.id, e.tenant_id, e.full_name
    FROM employees e
    LEFT JOIN employee_profiles p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
    WHERE p.profile_photo IS NULL OR p.profile_photo = ''
  `);

  let fi = 0;
  let mi = 0;

  for (const r of rows) {
    const first = String(r.full_name).trim().toLowerCase().split(/\s+/)[0];
    const isFemale = FEMALE_FIRST_NAMES.has(first);
    const srcName = isFemale
      ? `f${String((fi++ % 21) + 1).padStart(2, '0')}.jpg`
      : `m${String((mi++ % 37) + 1).padStart(2, '0')}.jpg`;
    const destName = `demo-emp-${r.id}.jpg`;
    await fs.copyFile(path.join(photosDir, srcName), path.join(uploadsDir, destName));
    await execSql(
      `INSERT INTO employee_profiles (employee_id, tenant_id, profile_photo)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE profile_photo = VALUES(profile_photo)`,
      [r.id, r.tenant_id, `/uploads/${destName}`]
    );
  }

  console.log(`Updated profile photos for ${rows.length} employees.`);
  await pool.end();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
