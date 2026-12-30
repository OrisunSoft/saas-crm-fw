import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { ChatPhoto, ChatWindow, typingText } from '../components/chat/ChatWindow';
import { Card, inputClass, SkeletonRows } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { Chat, chatDay, lastLine, TEAM, useChat } from '../lib/chat';
import { formatInTimezone } from '../lib/format';
import { t } from '../lib/i18n';

function ChatRow({ chat, isOpen, onOpen }: { chat: Chat; isOpen: boolean; onOpen: () => void }) {
  const { tenant } = useAuth();
  const { me, online, typingIn } = useChat();
  const typing = typingIn(chat.chat);
  const { last } = chat;

  const sentAt = () => {
    const day = chatDay(last!.created_at, tenant?.timezone);
    return day === t('Today')
      ? formatInTimezone(last!.created_at, tenant?.timezone, { timeStyle: 'short' })
      : day;
  };
  const sender = last && (last.sender_id === me ? t('You') : chat.chat === TEAM && last.sender_name.split(' ')[0]);
  const about = chat.is_owner ? t('Main account') : chat.position ?? t('Manager');

  return (
    <button
      onClick={onOpen}
      aria-current={isOpen}
      className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${isOpen ? 'bg-slate-200' : 'hover:bg-slate-100'}`}
    >
      <ChatPhoto chat={chat} isOnline={online.includes(chat.chat)} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate font-medium">{chat.name ?? t('Whole team')}</span>
          {last && <span className="ml-auto shrink-0 text-2xs text-slate-500">{sentAt()}</span>}
        </span>
        <span className="flex items-center gap-2 text-xs">
          {typing.length > 0 ? (
            <span className="truncate font-medium text-emerald-700">{typingText(typing)}…</span>
          ) : (
            <span className="truncate text-slate-500">
              {last ? `${sender ? `${sender}: ` : ''}${lastLine(last)}` : chat.chat === TEAM ? t('Everyone together') : about}
            </span>
          )}
          {chat.unread > 0 && (
            <span className="ml-auto rounded-full bg-emerald-600 px-1.5 text-2xs font-semibold text-white">
              {Math.min(chat.unread, 99)}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

export function ChatPage() {
  const { chats } = useChat();
  const [search, setSearch] = useState('');
  const [params, setParams] = useSearchParams();
  const openId = params.has('with') ? Number(params.get('with')) : null;
  const open = chats.find((c) => c.chat === openId);

  // The team stays on top. Below it, the newest chat comes first.
  const [team, ...people] = chats;
  const newestFirst = people.sort((a, b) => (b.last?.id ?? 0) - (a.last?.id ?? 0));
  const shown = [team, ...newestFirst].filter((c) =>
    (c?.name ?? t('Whole team')).toLowerCase().includes(search.trim().toLowerCase())
  );

  if (!team) return <SkeletonRows />;
  return (
    <Card className="flex h-[calc(100dvh-5.5rem)] overflow-hidden md:h-[calc(100dvh-6.5rem)]">
      <aside
        className={`w-full shrink-0 flex-col border-slate-200 md:flex md:w-72 md:border-r lg:w-80 ${open ? 'hidden' : 'flex'}`}
      >
        <div className="space-y-2.5 border-b border-slate-200 p-3">
          <h1 className="text-lg font-semibold">{t('Team Chat')}</h1>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search people')}
              aria-label={t('Search people')}
              className={`!pl-8 text-xs ${inputClass}`}
            />
          </div>
        </div>
        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
          {shown.map((chat) => (
            <ChatRow
              key={chat.chat}
              chat={chat}
              isOpen={chat.chat === openId}
              onOpen={() => setParams({ with: String(chat.chat) })}
            />
          ))}
        </div>
      </aside>
      {open ? (
        <ChatWindow key={open.chat} chat={open} onBack={() => setParams({})} />
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center gap-1 bg-slate-100 p-6 text-center md:flex">
          <p className="font-semibold">{t('Choose a chat')}</p>
          <p className="text-xs text-slate-500">
            {t('Write to the whole team, or to one person in private.')}
          </p>
        </div>
      )}
    </Card>
  );
}
