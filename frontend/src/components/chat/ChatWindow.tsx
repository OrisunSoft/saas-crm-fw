import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Ban, Check, CheckCheck, Trash2, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { Chat, chatDay, chatOf, Message, TEAM, useChat } from '../../lib/chat';
import { isOnlyEmojis } from '../../lib/emojis';
import { formatInTimezone } from '../../lib/format';
import { t } from '../../lib/i18n';
import { Avatar } from '../EmployeeCard';
import { Modal, plainButton, primaryButton, SkeletonRows } from '../ui';
import { Composer } from './Composer';

export function ChatPhoto({ chat, isOnline = false }: { chat: Chat; isOnline?: boolean }) {
  return (
    <span className="relative shrink-0">
      {chat.chat === TEAM ? (
        <span className="metal-dark flex h-10 w-10 items-center justify-center rounded-full text-white">
          <Users className="h-5 w-5" />
        </span>
      ) : (
        <Avatar name={chat.name!} photo={chat.photo} className="h-10 w-10 text-xs" />
      )}
      {isOnline && (
        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500" />
      )}
    </span>
  );
}

export const typingText = (names: string[]) =>
  names.length === 1 ? t('{name} is typing', { name: names[0] }) : t('{names} are typing', { names: names.join(', ') });

function TypingDots() {
  return (
    <span aria-hidden className="flex items-center gap-1 py-1.5">
      {[0, 1, 2].map((n) => (
        <span
          key={n}
          className="typing-dot h-2 w-2 rounded-full bg-slate-500"
          style={{ animationDelay: `${n * 0.16}s` }}
        />
      ))}
    </span>
  );
}

const forRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The text with the names of tagged people in bold. */
function MessageText({ message, names }: { message: Message; names: string[] }) {
  if (names.length === 0) return <>{message.body}</>;
  const tags = names.map((name) => `@${name}`);
  const parts = message.body.split(new RegExp(`(${tags.map(forRegex).join('|')})`));
  return (
    <>
      {parts.map((part, i) =>
        tags.includes(part) ? (
          <strong key={i} className="rounded bg-current/10 font-semibold underline decoration-dotted underline-offset-2">
            {part}
          </strong>
        ) : (
          part
        )
      )}
    </>
  );
}

function Bubble({ message, isMine, isFirst, isRead, tags, canDelete, onDelete }: {
  message: Message;
  isMine: boolean;
  /** First of several messages in a row by the same person. */
  isFirst: boolean;
  isRead: boolean;
  tags: string[];
  canDelete: boolean;
  onDelete: () => void;
}) {
  const { tenant } = useAuth();
  const isLarge = !message.deleted_at && isOnlyEmojis(message.body);
  return (
    <div className={`group flex items-center gap-1 ${isMine ? 'flex-row-reverse' : ''} ${isFirst ? 'mt-2.5' : 'mt-0.5'}`}>
      <div
        className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-sm shadow-sm ${
          isMine ? 'bg-slate-800 text-white' : 'bg-white text-slate-900'
        } ${isFirst ? (isMine ? 'rounded-tr-md' : 'rounded-tl-md') : ''}`}
      >
        {isFirst && !isMine && message.recipient_id === null && (
          <p className="text-xs font-semibold text-slate-600">{message.sender_name}</p>
        )}
        {message.deleted_at ? (
          <p className="flex items-center gap-1.5 italic opacity-60">
            <Ban className="h-3.5 w-3.5" />
            {message.deleted_by === message.sender_id
              ? t('Message deleted')
              : t('Deleted by the main account')}
          </p>
        ) : (
          <p className={`whitespace-pre-wrap break-words ${isLarge ? 'py-1 text-4xl leading-tight' : ''}`}>
            <MessageText message={message} names={tags} />
          </p>
        )}
        <p className="flex items-center justify-end gap-1 text-2xs opacity-70">
          {formatInTimezone(message.created_at, tenant?.timezone, { timeStyle: 'short' })}
          {isMine && !message.deleted_at && (
            <span role="img" aria-label={isRead ? t('Read') : t('Sent')} title={isRead ? t('Read') : t('Sent')}>
              {isRead ? <CheckCheck className="h-3.5 w-3.5 text-sky-300" /> : <Check className="h-3.5 w-3.5" />}
            </span>
          )}
        </p>
      </div>
      {canDelete && !message.deleted_at && (
        <button
          onClick={onDelete}
          aria-label={t('Delete message')}
          title={t('Delete message')}
          // Fingers cannot hover, so on a phone the button always shows.
          className="rounded-full p-1.5 text-slate-400 opacity-0 hover:bg-rose-50 hover:text-rose-600 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-60"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function ChatWindow({ chat, onBack }: { chat: Chat; onBack: () => void }) {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const { me, chats, online, typingIn, listen, openChat } = useChat();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [reads, setReads] = useState<Record<number, number>>({});
  const [deleting, setDeleting] = useState<Message | null>(null);
  const id = chat.chat;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/chat/chats/${id}`);
      setMessages(data.messages);
      setHasMore(data.hasMore);
      setReads(data.reads);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  }, [id, toast]);

  /** Adds a message or replaces the one with the same id. */
  const save = useCallback((message: Message) => {
    setMessages((now) =>
      now && [...now.filter((m) => m.id !== message.id), message].sort((a, b) => a.id - b.id)
    );
  }, []);

  useEffect(() => {
    load();
    openChat.current = id;
    const stop = listen((event) => {
      // Messages may have been missed while the connection was away.
      if (event.type === 'ready') load();
      if ((event.type === 'message' || event.type === 'deleted') && chatOf(event.message, me) === id) {
        save(event.message);
      }
      if (event.type === 'read' && event.userId !== me && (id === TEAM ? event.chat === TEAM : event.chat === me && event.userId === id)) {
        setReads((now) => ({ ...now, [event.userId]: event.lastId }));
      }
    });
    return () => {
      stop();
      openChat.current = null;
    };
  }, [id, me, load, save, listen, openChat]);

  const newestFromOthers = messages?.filter((m) => m.sender_id !== me).pop()?.id;
  useEffect(() => {
    const markRead = () => {
      if (!newestFromOthers || document.hidden) return;
      // The next message marks this one too, so a failed try needs no message.
      api.post(`/chat/chats/${id}/read`, { lastId: newestFromOthers }).catch(() => {});
    };
    markRead();
    document.addEventListener('visibilitychange', markRead);
    return () => document.removeEventListener('visibilitychange', markRead);
  }, [id, newestFromOthers]);

  const loadOlder = async () => {
    try {
      const { data } = await api.get(`/chat/chats/${id}?before=${messages![0].id}`);
      setMessages((now) => [...data.messages, ...now!]);
      setHasMore(data.hasMore);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const remove = async () => {
    try {
      save((await api.delete(`/chat/messages/${deleting!.id}`)).data);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setDeleting(null);
    }
  };

  const people = chats.filter((c) => c.chat !== TEAM);
  const readers = id === TEAM ? people.filter((c) => c.is_active).map((c) => c.chat) : [id];
  const isRead = (message: Message) =>
    readers.length > 0 && readers.every((reader) => (reads[reader] ?? 0) >= message.id);
  const nameOf = (userId: number) =>
    userId === me ? '' : people.find((c) => c.chat === userId)?.name ?? '';
  const { user } = useAuth();
  const parseMentions = (raw: unknown): number[] => {
    if (Array.isArray(raw)) return raw.map(Number);
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.map(Number) : [];
      } catch {
        return [];
      }
    }
    return [];
  };
  const tagsOf = (message: Message) =>
    parseMentions(message.mentions)
      .map((userId) => (userId === me ? user!.fullName : nameOf(userId)))
      .filter(Boolean);

  const typing = typingIn(id);
  const onlineCount = people.filter((c) => online.includes(c.chat)).length;
  const subtitle =
    typing.length > 0
      ? `${typingText(typing)}…`
      : id === TEAM
        ? t('{n} people, {online} online', { n: people.filter((c) => c.is_active).length + 1, online: onlineCount + 1 })
        : online.includes(id) ? t('Online') : t('Offline');

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-3 py-2.5">
        <button onClick={onBack} aria-label={t('Back')} className="rounded-full p-1.5 hover:bg-slate-100 md:hidden">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <ChatPhoto chat={chat} isOnline={online.includes(id)} />
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{chat.name ?? t('Whole team')}</h2>
          <p aria-live="polite" className="truncate text-xs text-slate-500">{subtitle}</p>
        </div>
      </header>

      {/* Turned around, so it opens at the newest message and stays there. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto bg-slate-100 px-3 py-4 sm:px-5">
        <div>
          {!messages && <SkeletonRows />}
          {hasMore && (
            <button onClick={loadOlder} className={`mx-auto !flex ${plainButton}`}>
              {t('Older messages')}
            </button>
          )}
          {messages?.length === 0 && (
            <p className="py-10 text-center text-xs text-slate-500">{t('No messages yet. Say hello 👋')}</p>
          )}
          {messages?.map((message, i) => {
            const before = messages[i - 1];
            const day = chatDay(message.created_at, tenant?.timezone);
            const isNewDay = !before || chatDay(before.created_at, tenant?.timezone) !== day;
            const isMine = message.sender_id === me;
            return (
              <React.Fragment key={message.id}>
                {isNewDay && (
                  <p className="mx-auto my-3 w-fit rounded-full bg-white px-3 py-1 text-2xs font-medium text-slate-500 shadow-sm">
                    {day}
                  </p>
                )}
                <Bubble
                  message={message}
                  isMine={isMine}
                  isFirst={isNewDay || before.sender_id !== message.sender_id}
                  isRead={isMine && isRead(message)}
                  tags={tagsOf(message)}
                  canDelete={isMine || Boolean(tenant?.isOwner)}
                  onDelete={() => setDeleting(message)}
                />
              </React.Fragment>
            );
          })}
          {typing.length > 0 && (
            <div className="rise mt-2.5 w-fit rounded-2xl rounded-tl-md bg-white px-3 py-1.5 shadow-sm">
              <p className="text-xs font-semibold text-slate-600">{typing.join(', ')}</p>
              <TypingDots />
            </div>
          )}
        </div>
      </div>

      <Composer chat={chat} onSent={save} />

      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title={t('Delete this message?')}
        maxWidth="max-w-sm"
      >
        <p>{t('It is removed for everyone and cannot be brought back.')}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => setDeleting(null)} className={plainButton}>{t('Cancel')}</button>
          <button onClick={remove} className={primaryButton}>{t('Delete')}</button>
        </div>
      </Modal>
    </section>
  );
}
