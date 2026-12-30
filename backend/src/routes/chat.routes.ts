import { Router, Response } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { execSql, queryRows } from '../config/db.js';
import { requireAuth, requirePermission, requireTenant } from '../middleware/auth.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { recordAudit } from '../utils/audit.js';
import { signedFileUrl } from '../utils/files.js';
import { chatPeople, push, TEAM } from '../utils/live.js';
import { notify } from '../utils/notify.js';

const router = Router();
router.use(requireAuth, requireTenant, requirePermission('chat.use'));

// Chat 0 is the whole team, any other number is the user id of the other person.
router.param('chat', (_req, res, next, value) => {
  if (/^\d{1,15}$/.test(value)) return next();
  res.status(404).json({ error: 'Message not found' });
});

const PAGE_SIZE = 50;

const MESSAGE_SQL = `
  SELECT m.id, m.sender_id, m.recipient_id, m.body, m.mentions, m.created_at, m.deleted_at,
         m.deleted_by, u.full_name AS sender_name
  FROM chat_messages m JOIN users u ON u.id = m.sender_id`;

/** SQL test for the messages between me and the other person, or of the whole team. */
function inChat(me: number, chat: number): { clause: string; params: number[] } {
  if (chat === TEAM) return { clause: 'm.recipient_id IS NULL', params: [] };
  return {
    clause: '((m.sender_id = ? AND m.recipient_id = ?) OR (m.sender_id = ? AND m.recipient_id = ?))',
    params: [me, chat, chat, me],
  };
}

/** Everyone who sees this message or chat now. */
async function readersOf(tenantId: number, me: number, chat: number): Promise<number[]> {
  const people = await chatPeople(tenantId);
  return chat === TEAM ? people : people.filter((id) => id === me || id === chat);
}

/** The team and every person, with the last message and the number of unread ones. */
router.get('/chats', async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const me = req.user!.id;
  const [people, lastMessages] = await Promise.all([
    // People without access any more stay in the list while there are messages with them.
    queryRows<RowDataPacket[]>(
      `SELECT * FROM (
         SELECT u.id AS chat, u.full_name AS name, r.is_system AS is_owner, p.profile_photo AS photo,
                g.designation_name AS position,
                (m.account_status = 'ACTIVE' AND EXISTS (
                  SELECT 1 FROM role_permissions x
                  WHERE x.role_id = m.role_id AND x.permission_code = 'chat.use'
                )) AS is_active
         FROM memberships m
         JOIN users u ON u.id = m.user_id AND NOT u.is_platform_admin
         JOIN roles r ON r.id = m.role_id
         LEFT JOIN employees e ON e.tenant_id = m.tenant_id AND e.user_id = m.user_id
         LEFT JOIN employee_profiles p ON p.employee_id = e.id
         LEFT JOIN designations g ON g.id = e.designation_id
         WHERE m.tenant_id = ? AND m.user_id <> ?
       ) person
       WHERE is_active OR EXISTS (
         SELECT 1 FROM chat_messages c
         WHERE c.tenant_id = ? AND ((c.sender_id = ? AND c.recipient_id = person.chat)
           OR (c.sender_id = person.chat AND c.recipient_id = ?))
       )
       ORDER BY name`,
      [tid, me, tid, me, me]
    ),
    // shortcut: looks at all my messages each time, save a counter per chat once there are 100,000s
    queryRows<RowDataPacket[]>(
      `SELECT x.chat, x.unread, last.*
       FROM (
         SELECT c.chat, MAX(c.id) AS last_id,
                SUM(c.sender_id <> ? AND c.deleted_at IS NULL AND c.created_at >= mine.created_at
                    AND c.id > COALESCE(r.last_read_id, 0)) AS unread
         FROM (
           SELECT id, sender_id, deleted_at, created_at,
                  CASE WHEN recipient_id IS NULL THEN 0
                       WHEN sender_id = ? THEN recipient_id ELSE sender_id END AS chat
           FROM chat_messages
           WHERE tenant_id = ? AND (recipient_id IS NULL OR sender_id = ? OR recipient_id = ?)
         ) c
         JOIN memberships mine ON mine.tenant_id = ? AND mine.user_id = ?
         LEFT JOIN chat_reads r ON r.tenant_id = ? AND r.user_id = ? AND r.chat_with = c.chat
         GROUP BY c.chat
       ) x JOIN (${MESSAGE_SQL}) last ON last.id = x.last_id`,
      [me, me, tid, me, me, tid, me, tid, me]
    ),
  ]);

  const withLast = (chat: number) => {
    const found = lastMessages.find((row) => row.chat === chat);
    if (!found) return { chat, unread: 0, last: null };
    const { chat: _chat, unread, ...last } = found;
    return { chat, unread, last };
  };
  res.json([
    { name: null, is_active: true, ...withLast(TEAM) },
    ...people.map((p) => ({
      ...p,
      is_owner: Boolean(p.is_owner),
      is_active: Boolean(p.is_active),
      photo: signedFileUrl(p.photo),
      ...withLast(p.chat),
    })),
  ]);
});

/** The newest messages of a chat, or the ones before a message, and how far others have read. */
router.get('/chats/:chat', async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const me = req.user!.id;
  const chat = Number(req.params.chat);
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
  const { clause, params } = inChat(me, chat);

  const [messages, reads] = await Promise.all([
    queryRows<RowDataPacket[]>(
      `${MESSAGE_SQL}
       WHERE m.tenant_id = ? AND m.id < ? AND ${clause}
       ORDER BY m.id DESC LIMIT ?`,
      [tid, before, ...params, PAGE_SIZE]
    ),
    queryRows<RowDataPacket[]>(
      `SELECT user_id, last_read_id FROM chat_reads
       WHERE tenant_id = ? AND user_id <> ? AND ${chat === TEAM ? 'chat_with = ?' : 'chat_with = ? AND user_id = ?'}`,
      chat === TEAM ? [tid, me, TEAM] : [tid, me, me, chat]
    ),
  ]);
  res.json({
    messages: messages.reverse(),
    hasMore: messages.length === PAGE_SIZE,
    reads: Object.fromEntries(reads.map((r) => [r.user_id, r.last_read_id])),
  });
});

router.post('/chats/:chat', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z
    .object({
      body: z.string().trim().min(1).max(2000),
      mentions: z.array(z.number().int()).max(50).default([]),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Write a message of up to 2000 letters' });
    return;
  }
  const tid = req.tenant!.tenantId;
  const me = req.user!.id;
  const chat = Number(req.params.chat);
  const readers = await readersOf(tid, me, chat);
  if (chat !== TEAM && (chat === me || !readers.includes(chat))) {
    res.status(404).json({ error: 'This person cannot get messages' });
    return;
  }

  const mentions = [...new Set(parsed.data.mentions)].filter((id) => id !== me && readers.includes(id));
  const { insertId } = await execSql(
    `INSERT INTO chat_messages (tenant_id, sender_id, recipient_id, body, mentions)
     VALUES (?, ?, ?, ?, ?)`,
    [tid, me, chat === TEAM ? null : chat, parsed.data.body, JSON.stringify(mentions)]
  );
  const [message] = await queryRows<RowDataPacket[]>(`${MESSAGE_SQL} WHERE m.id = ?`, [insertId]);
  push(tid, readers, { type: 'message', message });

  if (chat === TEAM) {
    await notify(tid, mentions, {
      title: 'You were tagged',
      message: '{name} tagged you in the team chat.',
      values: { name: req.user!.fullName },
      about: 'chat',
      aboutId: insertId,
    });
  }
  res.status(201).json(message);
});

router.post('/chats/:chat/read', async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const me = req.user!.id;
  const chat = Number(req.params.chat);
  const { clause, params } = inChat(me, chat);
  const [{ lastId }] = await queryRows<RowDataPacket[]>(
    `SELECT MAX(m.id) AS lastId FROM chat_messages m WHERE m.tenant_id = ? AND m.id <= ? AND ${clause}`,
    [tid, Number(req.body.lastId) || 0, ...params]
  );
  if (lastId) {
    await execSql(
      `INSERT INTO chat_reads (tenant_id, user_id, chat_with, last_read_id) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE last_read_id = GREATEST(last_read_id, VALUES(last_read_id))`,
      [tid, me, chat, lastId]
    );
    push(tid, await readersOf(tid, me, chat), { type: 'read', userId: me, chat, lastId });
  }
  res.json({ ok: true });
});

/** People delete their own messages. The owner deletes any message in a chat they are part of. */
router.delete('/messages/:id', async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const me = req.user!.id;
  const [message] = await queryRows<RowDataPacket[]>(
    `${MESSAGE_SQL}
     WHERE m.tenant_id = ? AND m.id = ? AND m.deleted_at IS NULL
       AND (m.recipient_id IS NULL OR m.sender_id = ? OR m.recipient_id = ?)`,
    [tid, Number(req.params.id), me, me]
  );
  if (!message) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }
  const isMine = message.sender_id === me;
  if (!isMine && !req.tenant!.isOwner) {
    res.status(403).json({ error: 'Only the main account can delete messages of others' });
    return;
  }
  await execSql(
    `UPDATE chat_messages SET body = '', mentions = NULL, deleted_at = UTC_TIMESTAMP(), deleted_by = ?
     WHERE id = ?`,
    [me, message.id]
  );
  const [deleted] = await queryRows<RowDataPacket[]>(`${MESSAGE_SQL} WHERE m.id = ?`, [message.id]);
  const other = isMine ? message.recipient_id : message.sender_id;
  const chat = message.recipient_id === null ? TEAM : other;
  push(tid, await readersOf(tid, me, chat), { type: 'deleted', message: deleted });

  if (!isMine) {
    await recordAudit({
      tenantId: tid,
      userId: me,
      moduleCode: 'core',
      action: 'CHAT_MESSAGE_DELETE',
      entityType: 'chat_messages',
      entityId: message.id,
      newValues: { sender: message.sender_name, sent: message.created_at },
      req,
    });
  }
  res.json(deleted);
});

export default router;
