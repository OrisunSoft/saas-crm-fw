import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, getAccessToken } from './api';
import { formatDay, localDay } from './format';
import { t } from './i18n';

/** Chat number of the whole team. Any other chat has the user id of the other person. */
export const TEAM = 0;

export interface Message {
  id: number;
  sender_id: number;
  sender_name: string;
  recipient_id: number | null;
  body: string;
  /** User ids of the tagged people. */
  mentions: number[] | null;
  created_at: string;
  deleted_at: string | null;
  deleted_by: number | null;
}

export interface Chat {
  chat: number;
  /** Null for the whole team. */
  name: string | null;
  is_owner?: boolean;
  position?: string | null;
  photo?: string | null;
  /** False when this person lost their access. Old messages stay readable. */
  is_active: boolean;
  unread: number;
  last: Message | null;
}

export type LiveEvent =
  | { type: 'ready' | 'access' }
  | { type: 'online'; userIds: number[] }
  | { type: 'typing'; userId: number; chat: number }
  | { type: 'read'; userId: number; chat: number; lastId: number }
  | { type: 'message' | 'deleted'; message: Message };

const RETRY_MS = 3_000;
const TYPING_SENT_EVERY_MS = 2_000;
const TYPING_SHOWN_MS = 4_000;

/** The chat that a message belongs to, seen from me. */
export function chatOf(message: Message, me: number): number {
  if (message.recipient_id === null) return TEAM;
  return message.sender_id === me ? message.recipient_id : message.sender_id;
}

export function lastLine(message: Message | null): string {
  if (!message) return '';
  return message.deleted_at ? t('Message deleted') : message.body;
}

/** "Today", "Yesterday" or a date. */
export function chatDay(utc: string, timeZone?: string): string {
  const day = new Date(utc).toLocaleDateString('en-CA', { timeZone });
  if (day === localDay(timeZone)) return t('Today');
  return day === localDay(timeZone, -1) ? t('Yesterday') : formatDay(day);
}

/** Keeps the chat connected on every page, for the unread number in the menu. */
export function useLiveChat() {
  const { user, tenant, refreshMe } = useAuth();
  const { toast } = useToast();
  const me = user?.id ?? 0;
  const tenantId = tenant?.tenantId;
  const isAllowed = Boolean(tenant?.permissions.includes('chat.use'));

  const [chats, setChats] = useState<Chat[]>([]);
  const [online, setOnline] = useState<number[]>([]);
  const [typing, setTyping] = useState<{ userId: number; chat: number; until: number }[]>([]);
  const socket = useRef<WebSocket | null>(null);
  const listeners = useRef(new Set<(event: LiveEvent) => void>());
  /** The chat on the screen. Its messages need no toast. */
  const openChat = useRef<number | null>(null);
  const typingSentAt = useRef(0);

  const load = useCallback(async () => setChats((await api.get('/chat/chats')).data), []);

  useEffect(() => {
    setChats([]);
    if (!isAllowed) return;
    let retry: ReturnType<typeof setTimeout>;
    let hasLeft = false;

    const onEvent = (event: LiveEvent) => {
      if (event.type === 'online') setOnline(event.userIds);
      if (event.type === 'access') refreshMe();
      if (event.type === 'typing') {
        setTyping((now) => [
          ...now.filter((x) => x.userId !== event.userId),
          { userId: event.userId, chat: event.chat, until: Date.now() + TYPING_SHOWN_MS },
        ]);
      }
      if (event.type === 'message') {
        const { message } = event;
        setTyping((now) => now.filter((x) => x.userId !== message.sender_id));
        const chat = chatOf(message, me);
        const isSeen = openChat.current === chat && !document.hidden;
        const mentionIds: number[] = Array.isArray(message.mentions)
          ? message.mentions
          : typeof message.mentions === 'string'
            ? (() => {
                try {
                  const p = JSON.parse(message.mentions);
                  return Array.isArray(p) ? p : [];
                } catch {
                  return [];
                }
              })()
            : [];
        const isForMe = message.sender_id !== me && (chat !== TEAM || mentionIds.includes(me));
        if (isForMe && !isSeen) toast(`${message.sender_name}: ${message.body.slice(0, 80)}`);
      }
      const changesList =
        event.type === 'ready' || event.type === 'message' || event.type === 'deleted' ||
        (event.type === 'read' && event.userId === me);
      // The next event loads the list again, so a failed try needs no message.
      if (changesList) load().catch(() => {});
      listeners.current.forEach((listener) => listener(event));
    };

    const connect = async () => {
      try {
        // Also renews the access token when it has expired.
        await load();
      } catch (err) {
        const status = (err as { response?: { status: number } }).response?.status;
        const isRefused = status === 401 || status === 403;
        if (!hasLeft && !isRefused) retry = setTimeout(connect, RETRY_MS);
        return;
      }
      if (hasLeft) return;
      const wsOrigin = (
        import.meta.env.VITE_API_URL
          ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '')
          : window.location.origin
      ).replace(/^http/, 'ws');
      const live = new WebSocket(`${wsOrigin}/api/chat/live`);
      socket.current = live;
      live.onopen = () => live.send(JSON.stringify({ token: getAccessToken() }));
      live.onmessage = (e) => !hasLeft && onEvent(JSON.parse(e.data));
      live.onclose = () => {
        if (hasLeft) return;
        setOnline([]);
        retry = setTimeout(connect, RETRY_MS);
      };
    };
    connect();

    return () => {
      hasLeft = true;
      clearTimeout(retry);
      socket.current?.close();
      setOnline([]);
      setTyping([]);
    };
  }, [isAllowed, tenantId, me, load, refreshMe, toast]);

  // Someone who stopped typing sends nothing, so the dots end by themselves.
  useEffect(() => {
    if (typing.length === 0) return;
    const nextEnd = Math.min(...typing.map((x) => x.until)) - Date.now();
    const timer = setTimeout(() => setTyping((now) => now.filter((x) => x.until > Date.now())), nextEnd + 20);
    return () => clearTimeout(timer);
  }, [typing]);

  const sendTyping = (chat: number) => {
    const isOpen = socket.current?.readyState === WebSocket.OPEN;
    if (!isOpen || Date.now() - typingSentAt.current < TYPING_SENT_EVERY_MS) return;
    typingSentAt.current = Date.now();
    socket.current!.send(JSON.stringify({ typing: chat }));
  };
  /** After a message, the next letter shows the dots again at once. */
  const typingDone = () => {
    typingSentAt.current = 0;
  };

  const listen = useCallback((listener: (event: LiveEvent) => void) => {
    listeners.current.add(listener);
    return () => void listeners.current.delete(listener);
  }, []);

  return {
    me,
    chats,
    online,
    unread: chats.reduce((sum, chat) => sum + chat.unread, 0),
    /** Names of the people who are typing in this chat. */
    typingIn: (chat: number) =>
      typing
        .filter((x) => x.chat === chat)
        .map((x) => chats.find((c) => c.chat === x.userId)?.name ?? '')
        .filter(Boolean),
    sendTyping,
    typingDone,
    listen,
    openChat,
  };
}

export type LiveChat = ReturnType<typeof useLiveChat>;

export const ChatContext = createContext<LiveChat | null>(null);

export function useChat(): LiveChat {
  const chat = useContext(ChatContext);
  if (!chat) throw new Error('useChat must be used inside AppShell');
  return chat;
}
