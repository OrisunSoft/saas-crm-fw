import { IncomingMessage } from 'node:http';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import { WebSocket, WebSocketServer } from 'ws';
import { env } from '../config/env.js';
import { queryRows } from '../config/db.js';
import { loadTenantContext } from '../middleware/auth.js';
import { AuthJwtPayload } from '../types/auth.js';

interface SharerEntry {
  socket: WebSocket;
  tenantId: number;
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  deviceType: string;
}

interface ViewerEntry {
  socket: WebSocket;
  viewerId: string;
  tenantId: number;
}

const sharers = new Map<string, SharerEntry>(); // key: `${tenantId}:${employeeId}`
const viewers = new Map<string, ViewerEntry>(); // key: viewerId
let viewerSeq = 1;

function listTenantSharers(tenantId: number) {
  const list: Array<{
    employeeId: number;
    employeeName: string;
    employeeCode: string;
    deviceType: string;
  }> = [];
  for (const s of sharers.values()) {
    if (s.tenantId === tenantId && s.socket.readyState === WebSocket.OPEN) {
      list.push({
        employeeId: s.employeeId,
        employeeName: s.employeeName,
        employeeCode: s.employeeCode,
        deviceType: s.deviceType,
      });
    }
  }
  return list;
}

function broadcastSharers(tenantId: number) {
  const payload = JSON.stringify({ type: 'sharers', sharers: listTenantSharers(tenantId) });
  for (const v of viewers.values()) {
    if (v.tenantId === tenantId && v.socket.readyState === WebSocket.OPEN) {
      v.socket.send(payload);
    }
  }
}

export function createScreenLiveWss(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const alive = new WeakSet<WebSocket>();

  wss.on('connection', (socket: WebSocket, _req: IncomingMessage) => {
    alive.add(socket);
    let sharerKey: string | null = null;
    let viewerId: string | null = null;
    let tenantId: number | null = null;
    let employeeId: number | null = null;

    const authTimer = setTimeout(() => {
      if (!sharerKey && !viewerId) socket.close();
    }, 10_000);

    socket.on('pong', () => alive.add(socket));
    socket.on('error', () => socket.terminate());

    socket.on('message', async (raw) => {
      try {
        const msg = JSON.parse(String(raw));

        if (msg.type === 'auth') {
          const login = jwt.verify(String(msg.token || ''), env.jwt.accessSecret) as AuthJwtPayload;
          const tenant = login.tenantId && (await loadTenantContext(login.userId, login.tenantId));
          if (!tenant || !['TRIAL', 'ACTIVE'].includes(tenant.tenantStatus)) {
            socket.close();
            return;
          }
          clearTimeout(authTimer);
          tenantId = tenant.tenantId;

          if (msg.role === 'sharer') {
            if (!tenant.employeeId) {
              socket.close();
              return;
            }
            employeeId = tenant.employeeId;
            const [emp] = await queryRows<RowDataPacket[]>(
              `SELECT full_name, employee_code FROM employees WHERE tenant_id = ? AND id = ? LIMIT 1`,
              [tenantId, employeeId]
            );
            sharerKey = `${tenantId}:${employeeId}`;
            const prev = sharers.get(sharerKey);
            if (prev && prev.socket !== socket && prev.socket.readyState === WebSocket.OPEN) {
              prev.socket.close();
            }
            sharers.set(sharerKey, {
              socket,
              tenantId,
              employeeId,
              employeeName: emp?.full_name || 'Employee',
              employeeCode: emp?.employee_code || '',
              deviceType: String(msg.deviceType || 'LAPTOP').slice(0, 20).toUpperCase(),
            });
            socket.send(JSON.stringify({ type: 'ready', role: 'sharer', employeeId }));
            broadcastSharers(tenantId);
          } else if (msg.role === 'viewer') {
            const allowed =
              tenant.permissions.includes('attendance.configure') ||
              tenant.permissions.includes('people.manage') ||
              tenant.permissions.includes('attendance.approve');
            if (!allowed) {
              socket.close();
              return;
            }
            viewerId = `v-${Date.now()}-${viewerSeq++}`;
            viewers.set(viewerId, { socket, viewerId, tenantId });
            socket.send(
              JSON.stringify({
                type: 'ready',
                role: 'viewer',
                viewerId,
                sharers: listTenantSharers(tenantId),
              })
            );
          } else {
            socket.close();
          }
          return;
        }

        // Viewer -> Sharer: watch request
        if (msg.type === 'watch' && viewerId && tenantId) {
          const target = sharers.get(`${tenantId}:${Number(msg.employeeId)}`);
          if (target && target.socket.readyState === WebSocket.OPEN) {
            target.socket.send(JSON.stringify({ type: 'watch', viewerId }));
          }
          return;
        }

        // Sharer -> Viewer: WebRTC offer / ice
        if ((msg.type === 'offer' || msg.type === 'sharer-ice') && sharerKey && employeeId) {
          const v = viewers.get(String(msg.viewerId || ''));
          if (v && v.tenantId === tenantId && v.socket.readyState === WebSocket.OPEN) {
            v.socket.send(
              JSON.stringify({
                type: msg.type,
                employeeId,
                sdp: msg.sdp,
                candidate: msg.candidate,
              })
            );
          }
          return;
        }

        // Viewer -> Sharer: WebRTC answer / ice
        if ((msg.type === 'answer' || msg.type === 'viewer-ice') && viewerId && tenantId) {
          const target = sharers.get(`${tenantId}:${Number(msg.employeeId)}`);
          if (target && target.socket.readyState === WebSocket.OPEN) {
            target.socket.send(
              JSON.stringify({
                type: msg.type,
                viewerId,
                sdp: msg.sdp,
                candidate: msg.candidate,
              })
            );
          }
        }
      } catch {
        socket.close();
      }
    });

    socket.on('close', () => {
      clearTimeout(authTimer);
      if (sharerKey) {
        const cur = sharers.get(sharerKey);
        if (cur && cur.socket === socket) {
          sharers.delete(sharerKey);
          if (tenantId) broadcastSharers(tenantId);
        }
      }
      if (viewerId) {
        viewers.delete(viewerId);
      }
    });
  });

  setInterval(() => {
    for (const s of wss.clients) {
      if (!alive.has(s)) s.terminate();
      alive.delete(s);
      if (s.readyState === WebSocket.OPEN) s.ping();
    }
  }, 25_000);

  return wss;
}
