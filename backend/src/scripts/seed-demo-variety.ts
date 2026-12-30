import { execSql, pool, queryRows } from '../config/db.js';
import { RowDataPacket, ResultSetHeader } from 'mysql2/promise';

async function main() {
  const [tenant] = await queryRows<RowDataPacket[]>(
    `SELECT id FROM tenants WHERE slug = 'acme-precision' LIMIT 1`
  );
  if (!tenant) {
    console.log('Acme Precision tenant not found');
    await pool.end();
    return;
  }
  const tid = Number(tenant.id);

  // Ensure location & travel alert columns/tables exist
  await execSql(`
    CREATE TABLE IF NOT EXISTS attendance_location_logs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      employee_id BIGINT NOT NULL,
      session_id BIGINT NOT NULL,
      latitude DECIMAL(10, 7) NOT NULL,
      longitude DECIMAL(10, 7) NOT NULL,
      accuracy_meters DECIMAL(10, 2) NULL,
      battery_level TINYINT NULL,
      battery_charging TINYINT(1) NULL,
      device_type VARCHAR(30) NULL,
      device_id VARCHAR(80) NULL,
      device_name VARCHAR(120) NULL,
      network_type VARCHAR(24) NULL,
      signal_bars TINYINT NULL,
      offline_toggles INT NOT NULL DEFAULT 0,
      recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_loc_session (tenant_id, session_id, recorded_at)
    )
  `);
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS device_id VARCHAR(80) NULL`).catch(() => {});
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS device_name VARCHAR(120) NULL`).catch(() => {});
  await execSql(`
    CREATE TABLE IF NOT EXISTS attendance_travel_alerts (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      employee_id BIGINT NOT NULL,
      alert_type ENUM('IMPOSSIBLE_TRAVEL', 'DEVICE_CHANGE', 'BOTH') NOT NULL,
      prev_latitude DECIMAL(10, 7) NOT NULL,
      prev_longitude DECIMAL(10, 7) NOT NULL,
      prev_at DATETIME NOT NULL,
      prev_device_id VARCHAR(80) NULL,
      prev_device_name VARCHAR(120) NULL,
      curr_latitude DECIMAL(10, 7) NOT NULL,
      curr_longitude DECIMAL(10, 7) NOT NULL,
      curr_at DATETIME NOT NULL,
      curr_device_id VARCHAR(80) NULL,
      curr_device_name VARCHAR(120) NULL,
      distance_km DECIMAL(10, 2) NOT NULL,
      elapsed_minutes DECIMAL(10, 2) NOT NULL,
      speed_kmh DECIMAL(10, 2) NOT NULL,
      source ENUM('PUNCH', 'LIVE_GPS') NOT NULL DEFAULT 'PUNCH',
      status ENUM('OPEN', 'CONFIRMED', 'DISMISSED') NOT NULL DEFAULT 'OPEN',
      resolved_by BIGINT NULL,
      resolved_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_travel_alerts_tenant_status (tenant_id, status, created_at),
      INDEX idx_travel_alerts_emp (tenant_id, employee_id, created_at)
    )
  `);

  const today = new Date().toISOString().slice(0, 10);

  // Demo staff profiles with varied live GPS trails, battery, network, and devices
  const staffTracks: {
    empId: number;
    deviceId: string;
    deviceName: string;
    deviceType: string;
    battery: number | null;
    charging: number | null;
    net: string;
    bars: number;
    offline: number;
    active: boolean;
    points: [number, number, number][]; // [lat, lng, minutesAgo]
  }[] = [
    {
      // Meera Iyer (Manager) - Pune Hinjewadi -> Baner (LIVE, Android 5G 100%, 84% battery)
      empId: 3,
      deviceId: 'demo-dev-meera-android',
      deviceName: 'Android • Chrome',
      deviceType: 'Android',
      battery: 84,
      charging: 0,
      net: '5G/4G',
      bars: 4,
      offline: 0,
      active: true,
      points: [
        [18.5913, 73.7389, 95],
        [18.5842, 73.7510, 72],
        [18.5760, 73.7645, 50],
        [18.5675, 73.7780, 28],
        [18.5590, 73.7868, 8],
      ],
    },
    {
      // Suresh Nair (Demo Employee) - Pune Kothrud -> Deccan (LIVE, Desktop/Tablet Wi-Fi 100%, 68% battery)
      empId: 4,
      deviceId: 'demo-dev-suresh-win',
      deviceName: 'Windows • Chrome',
      deviceType: 'Desktop',
      battery: 68,
      charging: 0,
      net: 'Wi-Fi',
      bars: 4,
      offline: 0,
      active: true,
      points: [
        [18.5037, 73.8032, 85],
        [18.5089, 73.8165, 58],
        [18.5134, 73.8290, 32],
        [18.5196, 73.8412, 6],
      ],
    },
    {
      // Vikram Patil (Manager) - Mumbai BKC -> Andheri (LIVE, Android 4G 75%, 42% charging, 1x offline toggle)
      empId: 12,
      deviceId: 'demo-dev-vikram-iphone',
      deviceName: 'iPhone • Safari',
      deviceType: 'Android',
      battery: 42,
      charging: 1,
      net: '4G',
      bars: 3,
      offline: 1,
      active: true,
      points: [
        [19.0658, 72.8654, 90],
        [19.0821, 72.8592, 65],
        [19.0990, 72.8510, 40],
        [19.1136, 72.8467, 10],
      ],
    },
    {
      // Karan Mehta (Manager) - Pune Viman Nagar -> Kharadi (LIVE, iPhone Wi-Fi 100%)
      empId: 23,
      deviceId: 'demo-dev-karan-iphone',
      deviceName: 'iPhone • Safari',
      deviceType: 'iPhone',
      battery: null,
      charging: null,
      net: 'Wi-Fi',
      bars: 4,
      offline: 0,
      active: true,
      points: [
        [18.5679, 73.9143, 80],
        [18.5612, 73.9270, 52],
        [18.5540, 73.9385, 25],
        [18.5515, 73.9478, 5],
      ],
    },
  ];

  for (const s of staffTracks) {
    const [empExists] = await queryRows<RowDataPacket[]>(
      `SELECT id, shift_id FROM employees WHERE tenant_id = ? AND id = ? LIMIT 1`,
      [tid, s.empId]
    );
    if (!empExists) continue;

    await execSql(
      `INSERT INTO attendance_days
         (tenant_id, employee_id, attendance_date, shift_id, login_time, attendance_status, is_late)
       VALUES (?, ?, ?, ?, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 HOUR), 'PRESENT', 0)
       ON DUPLICATE KEY UPDATE
         attendance_status = 'PRESENT',
         login_time = COALESCE(login_time, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 HOUR))`,
      [tid, s.empId, today, empExists.shift_id ?? null]
    );
    const [day] = await queryRows<RowDataPacket[]>(
      `SELECT id FROM attendance_days WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ? LIMIT 1`,
      [tid, s.empId, today]
    );
    if (!day) continue;

    // Close existing sessions for today/active and create one clean session with rich trail
    await execSql(
      `UPDATE attendance_sessions SET session_status = 'CLOSED', logout_time = UTC_TIMESTAMP()
       WHERE tenant_id = ? AND employee_id = ? AND session_status = 'ACTIVE'`,
      [tid, s.empId]
    );

    const sRes = await execSql(
      `INSERT INTO attendance_sessions
         (tenant_id, employee_id, attendance_day_id, login_time, last_heartbeat, session_status, source, ip_address)
       VALUES (?, ?, ?, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 100 MINUTE), UTC_TIMESTAMP(), ?, 'MOBILE', '192.168.1.43')`,
      [tid, s.empId, Number(day.id), s.active ? 'ACTIVE' : 'CLOSED']
    ) as ResultSetHeader;
    const sessionId = Number(sRes.insertId);

    for (const [lat, lng, minsAgo] of s.points) {
      await execSql(
        `INSERT INTO attendance_location_logs
           (tenant_id, employee_id, session_id, latitude, longitude, accuracy_meters,
            battery_level, battery_charging, device_type, device_id, device_name,
            network_type, signal_bars, offline_toggles, recorded_at)
         VALUES (?, ?, ?, ?, ?, 12, ?, ?, ?, ?, ?, ?, ?, ?, DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? MINUTE))`,
        [
          tid,
          s.empId,
          sessionId,
          lat,
          lng,
          s.battery,
          s.charging,
          s.deviceType,
          s.deviceId,
          s.deviceName,
          s.net,
          s.bars,
          s.offline,
          minsAgo,
        ]
      );
    }
  }

  // Seed 2 realistic OPEN travel/device alerts if none exist yet
  const [existingAlerts] = await queryRows<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM attendance_travel_alerts WHERE tenant_id = ? AND status = 'OPEN'`,
    [tid]
  );
  if (Number(existingAlerts?.cnt || 0) === 0) {
    await execSql(
      `INSERT INTO attendance_travel_alerts
         (tenant_id, employee_id, alert_type,
          prev_latitude, prev_longitude, prev_at, prev_device_id, prev_device_name,
          curr_latitude, curr_longitude, curr_at, curr_device_id, curr_device_name,
          distance_km, elapsed_minutes, speed_kmh, source, status)
       VALUES
         (?, 12, 'BOTH',
          18.5204, 73.8567, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 32 MINUTE), 'demo-dev-vikram-android', 'Android • Chrome',
          19.1136, 72.8467, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 MINUTE), 'demo-dev-vikram-iphone', 'iPhone • Safari',
          124.60, 22.00, 339.82, 'LIVE_GPS', 'OPEN'),
         (?, 23, 'DEVICE_CHANGE',
          18.5679, 73.9143, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 80 MINUTE), 'demo-dev-karan-win', 'Windows • Chrome',
          18.5515, 73.9478, DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE), 'demo-dev-karan-iphone', 'iPhone • Safari',
          3.98, 75.00, 3.18, 'PUNCH', 'OPEN')`,
      [tid, tid]
    );
  }

  // Add varied Leave Requests for demo accounts if they have fewer than 2
  const [leaveType] = await queryRows<RowDataPacket[]>(
    `SELECT id FROM leave_types WHERE tenant_id = ? ORDER BY id LIMIT 1`,
    [tid]
  );
  if (leaveType) {
    const leaveSeeds: [number, string, string, string, string][] = [
      [3, '2026-12-31', '2026-12-31', 'Year-end family travel', 'APPROVED'],
      [4, '2027-01-04', '2027-01-05', 'Medical checkup & dental visit', 'PENDING'],
      [12, '2026-12-26', '2026-12-26', 'Personal bank work', 'APPROVED'],
      [23, '2027-01-08', '2027-01-08', 'Attending sister engagement', 'PENDING'],
    ];
    for (const [empId, start, end, reason, st] of leaveSeeds) {
      const [has] = await queryRows<RowDataPacket[]>(
        `SELECT id FROM leave_requests WHERE tenant_id = ? AND employee_id = ? AND start_date = ? LIMIT 1`,
        [tid, empId, start]
      );
      if (!has) {
        await execSql(
          `INSERT INTO leave_requests
             (tenant_id, employee_id, leave_type_id, start_date, end_date, total_days, reason, approval_status)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
          [tid, empId, Number(leaveType.id), start, end, reason, st]
        );
      }
    }
  }

  // Assign varied CRM Leads across demo user accounts (80, 81, 82, 83)
  const leadSeeds: [string, string, string, string, number, string, string, number][] = [
    ['Bharat Forge Components', 'Anirudh Deshmukh', 'anirudh@bharatforge-demo.in', '9822011223', 480000, 'DEMO_SCHEDULED', 'HIGH', 80],
    ['Western Auto Gears', 'Priya Kulkarni', 'priya@westerngears-demo.in', '9822044556', 320000, 'PROPOSAL_SENT', 'HIGH', 81],
    ['Konkan Marine Engg', 'Sagar Sawant', 'sagar@konkanmarine-demo.in', '9822077889', 750000, 'CONTACTED', 'MEDIUM', 82],
    ['Deccan CNC Solutions', 'Neha Joshi', 'neha@deccancnc-demo.in', '9822099001', 210000, 'NEW', 'MEDIUM', 83],
  ];
  for (const [comp, contact, email, phone, val, st, prio, assignedTo] of leadSeeds) {
    const [exists] = await queryRows<RowDataPacket[]>(
      `SELECT id FROM crm_leads WHERE tenant_id = ? AND company_name = ? LIMIT 1`,
      [tid, comp]
    );
    if (!exists) {
      await execSql(
        `INSERT INTO crm_leads
           (tenant_id, company_name, contact_person, email, phone, industry, source, service_interested, estimated_value, status, priority, assigned_to)
         VALUES (?, ?, ?, ?, ?, 'Manufacturing', 'Referral', 'CNC & Precision Tooling', ?, ?, ?, ?)`,
        [tid, comp, contact, email, phone, val, st, prio, assignedTo]
      );
    }
  }

  console.log('Seeded rich demo variety for Acme Precision (Live Map, Travel Alerts, Leaves, CRM Leads).');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
