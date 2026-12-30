import React, { useRef, useState } from 'react';
import { AtSign, SendHorizontal, Smile } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { Chat, Message, TEAM, useChat } from '../../lib/chat';
import { t } from '../../lib/i18n';
import { Avatar } from '../EmployeeCard';
import { EmojiPicker } from './EmojiPicker';

const MAX_LINES = 5;
const roundButton =
  'shrink-0 rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 aria-pressed:bg-slate-200';

/** Where people write. "@" opens the list of people to tag, Enter sends. */
export function Composer({ chat, onSent }: { chat: Chat; onSent: (message: Message) => void }) {
  const { chats, sendTyping, typingDone } = useChat();
  const { toast } = useToast();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [cursor, setCursor] = useState(0);
  const [tagged, setTagged] = useState<{ id: number; name: string }[]>([]);
  const [emojisOpen, setEmojisOpen] = useState(false);
  const [picked, setPicked] = useState(0);
  const [closedAt, setClosedAt] = useState(-1);

  // The word after the last "@" before the cursor.
  const search = /(?:^|\s)@([^@\n]{0,30})$/u.exec(text.slice(0, cursor))?.[1];
  const tagStart = search === undefined ? -1 : cursor - search.length - 1;
  const isMatch = (name: string) => name.toLowerCase().startsWith(search!.toLowerCase());
  const lastNameOf = (name: string) => name.slice(name.indexOf(' ') + 1);
  const people =
    tagStart < 0 || tagStart === closedAt
      ? []
      : chats
          .filter((c) => c.chat !== TEAM && c.is_active && (chat.chat === TEAM || c.chat === chat.chat))
          .filter((c) => isMatch(c.name!) || isMatch(lastNameOf(c.name!)))
          // First names before last names.
          .sort((x, y) => Number(isMatch(y.name!)) - Number(isMatch(x.name!)));

  /** Puts text in the place of the selection, or from another start up to the cursor. */
  const put = (added: string, from = box.current!.selectionStart) => {
    const el = box.current!;
    el.setRangeText(added, from, el.selectionEnd, 'end');
    setText(el.value);
    setCursor(el.selectionEnd);
    sendTyping(chat.chat);
  };

  const tag = (person: Chat) => {
    put(`@${person.name} `, tagStart);
    setTagged((now) => [...now, { id: person.chat, name: person.name! }]);
    setPicked(0);
    box.current!.focus();
  };

  const addEmoji = (emoji: string) => {
    put(emoji);
    // On a phone this would open the keyboard over the emojis.
    if (window.matchMedia('(hover: hover)').matches) box.current!.focus();
  };

  const startTag = () => {
    const before = text.slice(0, box.current!.selectionStart);
    setClosedAt(-1);
    put(!before || /\s$/.test(before) ? '@' : ' @');
    box.current!.focus();
  };

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    const mentions = tagged.filter((p) => body.includes(`@${p.name}`)).map((p) => p.id);
    setText('');
    setCursor(0);
    setTagged([]);
    setClosedAt(-1);
    setEmojisOpen(false);
    typingDone();
    try {
      onSent((await api.post(`/chat/chats/${chat.chat}`, { body, mentions })).data);
    } catch (err) {
      // Nothing that was written may get lost.
      setText((now) => (now ? `${body}\n${now}` : body));
      setTagged(tagged);
      toast(errorMessage(err, t('The message was not sent')), 'error');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Hindi and Marathi keyboards also use Enter to finish a word.
    if (e.nativeEvent.isComposing) return;
    if (people.length > 0) {
      const step = { ArrowDown: 1, ArrowUp: people.length - 1 }[e.key];
      if (step) setPicked((picked + step) % people.length);
      else if (e.key === 'Enter' || e.key === 'Tab') tag(people[picked] ?? people[0]);
      else if (e.key === 'Escape') setClosedAt(tagStart);
      else return;
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') setEmojisOpen(false);
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  if (!chat.is_active) {
    return (
      <p className="border-t border-slate-200 p-4 text-center text-xs text-slate-500">
        {t('This person cannot get messages')}
      </p>
    );
  }
  return (
    <div
      className="relative border-t border-slate-200 bg-white p-2.5"
      // Buttons and emojis leave the cursor in the text box, so Enter still sends.
      onMouseDown={(e) => e.target !== box.current && e.preventDefault()}
    >
      {people.length > 0 && (
        <ul
          role="listbox"
          aria-label={t('Tag a person')}
          className="rise absolute bottom-full left-2.5 mb-2 max-h-60 w-72 max-w-[calc(100%-1.25rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          {people.map((person, i) => (
            <li key={person.chat} role="option" aria-selected={i === picked}>
              <button
                onClick={() => tag(person)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-slate-100 ${
                  i === picked ? 'bg-slate-100' : ''
                }`}
              >
                <Avatar name={person.name!} photo={person.photo} className="h-7 w-7 text-2xs" />
                <span className="truncate text-sm">{person.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {emojisOpen && people.length === 0 && <EmojiPicker onPick={addEmoji} />}

      <div className="flex items-end gap-1">
        <button
          onClick={() => setEmojisOpen(!emojisOpen)}
          aria-pressed={emojisOpen}
          aria-label={t('Emojis')}
          title={t('Emojis')}
          className={roundButton}
        >
          <Smile className="h-5 w-5" />
        </button>
        <button onClick={startTag} aria-label={t('Tag a person')} title={t('Tag a person')} className={roundButton}>
          <AtSign className="h-5 w-5" />
        </button>
        <textarea
          ref={box}
          value={text}
          rows={Math.min(text.split('\n').length, MAX_LINES)}
          maxLength={2000}
          placeholder={t('Write a message')}
          aria-label={t('Write a message')}
          onChange={(e) => {
            setText(e.target.value);
            setCursor(e.target.selectionEnd);
            setPicked(0);
            if (e.target.value.trim()) sendTyping(chat.chat);
          }}
          onSelect={(e) => setCursor(e.currentTarget.selectionEnd)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 resize-none rounded-2xl placeholder-shown:overflow-hidden placeholder-shown:whitespace-nowrap border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
        />
        <button
          onClick={send}
          disabled={!text.trim()}
          aria-label={t('Send')}
          title={t('Send')}
          className="shrink-0 rounded-full bg-slate-900 p-2.5 text-white disabled:opacity-40"
        >
          <SendHorizontal className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
