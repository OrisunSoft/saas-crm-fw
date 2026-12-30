import { Server } from 'http';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import { WebSocket, WebSocketServer } from 'ws';
import { env } from '../config/env.js';
import { queryRows } from '../config/db.js';
import { loadTenantContext } from '../middleware/auth.js';
import { AuthJwtPayload } from '../types/auth.js';
import { createScreenLiveWss } from './screenLive.js';

/** Chat number of the whole team. Any other chat has the user id of the other person. */
export const TEAM = 0;

interface Person {
  tenantId: number;
  userId: number;
}

const SIGN_IN_MS = 10_000;
const PING_MS = 30_000;
// A page that reloads is back within this time, so nobody sees it go offline.
const OFFLINE_AFTER_MS = 4_000;

// shortcut: connections live in this process, pass events through Redis to run several servers
const sockets = new Map<WebSocket, Person>();

/** Everyone who may use the chat of this client right now. */
export async function chatPeople(tenantId: number): Promise<number[]> {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT m.user_id FROM memberships m
     JOIN role_permissions p ON p.role_id = m.role_id AND p.permission_code = 'chat.use'
     JOIN users u ON u.id = m.user_id AND NOT u.is_platform_admin
     WHERE m.tenant_id = ? AND m.account_status = 'ACTIVE'`,
    [tenantId]
  );
  return rows.map((row) => Number(row.user_id));
}

/** Sends an event to every open page of these people. */
export function push(tenantId: number, userIds: number[], event: Record<string, unknown>): void {
  const text = JSON.stringify(event);
  for (const [socket, person] of sockets) {
    if (person.tenantId === tenantId && userIds.includes(person.userId)) socket.send(text);
  }
}

/** Tells someone's open pages that their features changed, so that their menu follows at once. */
export const pushAccess = (tenantId: number, userId: number) =>
  push(tenantId, [userId], { type: 'access' });

async function pushOnline(tenantId: number): Promise<void> {
  const people = await chatPeople(tenantId);
  const open = [...sockets.values()].filter((p) => p.tenantId === tenantId).map((p) => p.userId);
  push(tenantId, people, { type: 'online', userIds: [...new Set(open)] });
}

/** The first message of a page holds its access token. Tokens do not belong in an address. */
async function signIn(socket: WebSocket, token: unknown): Promise<void> {
  const login = jwt.verify(String(token), env.jwt.accessSecret) as AuthJwtPayload & { exp: number };
  const tenant = login.tenantId && (await loadTenantContext(login.userId, login.tenantId));
  if (
    !tenant ||
    !['TRIAL', 'ACTIVE'].includes(tenant.tenantStatus) ||
    !tenant.permissions.includes('chat.use')
  ) {
    throw new Error('No access to the chat');
  }
  if (socket.readyState !== WebSocket.OPEN) return;
  sockets.set(socket, { tenantId: tenant.tenantId, userId: login.userId });
  // The page connects again with a new token, which checks the login again.
  const expires = setTimeout(() => socket.close(), login.exp * 1000 - Date.now());
  socket.on('close', () => clearTimeout(expires));
  socket.send(JSON.stringify({ type: 'ready' }));
  await pushOnline(tenant.tenantId);
}

async function passOnTyping({ tenantId, userId }: Person, chat: unknown): Promise<void> {
  const people = await chatPeople(tenantId);
  if (!people.includes(userId)) return;
  const others = people.filter((id) => id !== userId && (chat === TEAM || id === chat));
  push(tenantId, others, { type: 'typing', userId, chat: chat === TEAM ? TEAM : userId });
}

/** The live connection of the chat & WebRTC screen-share signaling. */
export function startLive(server: Server): void {
  const live = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const screenLive = createScreenLiveWss();

  server.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath === '/api/chat/live') {
      live.handleUpgrade(request, socket, head, (ws) => {
        live.emit('connection', ws, request);
      });
    } else if (urlPath === '/api/screen/live') {
      screenLive.handleUpgrade(request, socket, head, (ws) => {
        screenLive.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  // The HTTP server reports the same error, for example when the port is taken.
  live.on('error', () => {});
  const answered = new WeakSet<WebSocket>();

  live.on('connection', (socket) => {
    answered.add(socket);
    const tooLate = setTimeout(() => socket.close(), SIGN_IN_MS);
    let hasTried = false;

    socket.on('pong', () => answered.add(socket));
    socket.on('error', () => socket.terminate());
    socket.on('message', async (data) => {
      try {
        const { token, typing } = JSON.parse(String(data));
        const person = sockets.get(socket);
        if (person) return await passOnTyping(person, typing);
        if (hasTried) return;
        hasTried = true;
        await signIn(socket, token);
        clearTimeout(tooLate);
      } catch {
        socket.close();
      }
    });
    socket.on('close', () => {
      clearTimeout(tooLate);
      const person = sockets.get(socket);
      sockets.delete(socket);
      if (!person) return;
      setTimeout(() => {
        pushOnline(person.tenantId).catch((err) => console.error('Chat error:', err));
      }, OFFLINE_AFTER_MS);
    });
  });

  // A laptop that went to sleep never says goodbye, so silent connections are closed.
  setInterval(() => {
    for (const socket of live.clients) {
      if (!answered.has(socket)) socket.terminate();
      answered.delete(socket);
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }
  }, PING_MS);
}
