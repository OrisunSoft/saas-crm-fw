import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Bot,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, errorMessage } from '../lib/api';

interface AiChartItem {
  label: string;
  value: number;
  color: string;
}

interface AiChart {
  type: 'bar' | 'pie';
  title: string;
  unit?: string;
  data: AiChartItem[];
}

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  language?: 'en' | 'hi' | 'gu' | 'mr';
  engine?: string;
  charts?: AiChart[];
}

const LANG_SPEECH_MAP: Record<string, string> = {
  auto: 'en-IN',
  en: 'en-IN',
  hi: 'hi-IN',
  gu: 'gu-IN',
  mr: 'mr-IN',
};

function pickIndianVoice(voices: SpeechSynthesisVoice[], locale: string): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const base = locale.split('-')[0].toLowerCase();
  const indianNameHint =
    /india|indian|hindi|marathi|gujarati|heera|ravi|swara|madhur|aarohi|dhwani|neerja|prabhat|rishi|veena|lekha|google हिन्दी|google मराठी|google ગુજરાતી/i;

  // 1. Exact locale + known Indian/natural voice
  const exactIndian = voices.find(
    (v) => v.lang.toLowerCase() === locale.toLowerCase() && indianNameHint.test(v.name)
  );
  if (exactIndian) return exactIndian;

  // 2. Exact locale match (e.g. mr-IN, hi-IN, gu-IN, en-IN)
  const exactLocale = voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase());
  if (exactLocale) return exactLocale;

  // 3. Same base language with -IN region or Indian name
  const baseIndian = voices.find(
    (v) =>
      v.lang.toLowerCase().startsWith(base) &&
      (v.lang.toLowerCase().includes('-in') || indianNameHint.test(v.name))
  );
  if (baseIndian) return baseIndian;

  // 4. Any voice matching base language
  const baseAny = voices.find((v) => v.lang.toLowerCase().startsWith(base));
  if (baseAny) return baseAny;

  // 5. For Marathi (mr), Hindi (hi-IN) reads Devanagari fluently
  if (base === 'mr') {
    const hiVoice =
      voices.find((v) => v.lang.toLowerCase() === 'hi-in') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('hi'));
    if (hiVoice) return hiVoice;
  }

  return null;
}

type SpeechLangCode = 'en' | 'hi' | 'mr' | 'gu';

const MONTH_NAMES_BY_LANG: Record<SpeechLangCode, string[]> = {
  en: [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ],
  hi: [
    'जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून',
    'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर',
  ],
  mr: [
    'जानेवारी', 'फेब्रुवारी', 'मार्च', 'एप्रिल', 'मे', 'जून',
    'जुलै', 'ऑगस्ट', 'सप्टेंबर', 'ऑक्टोबर', 'नोव्हेंबर', 'डिसेंबर',
  ],
  gu: [
    'જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન',
    'જુલાઈ', 'ઓગસ્ટ', 'સપ્ટેમ્બર', 'ઓક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર',
  ],
};

const UNIT_WORDS_BY_LANG: Record<
  SpeechLangCode,
  { crore: string; lakh: string; thousand: string; rupees: string; percent: string; hours: string }
> = {
  en: { crore: 'crore', lakh: 'lakh', thousand: 'thousand', rupees: 'rupees', percent: 'percent', hours: 'hours' },
  hi: { crore: 'करोड़', lakh: 'लाख', thousand: 'हजार', rupees: 'रुपये', percent: 'प्रतिशत', hours: 'घंटे' },
  mr: { crore: 'कोटी', lakh: 'लाख', thousand: 'हजार', rupees: 'रुपये', percent: 'टक्के', hours: 'तास' },
  gu: { crore: 'કરોડ', lakh: 'લાખ', thousand: 'હજાર', rupees: 'રૂપિયા', percent: 'ટકા', hours: 'કલાક' },
};

function numberToIndianSpoken(n: number, langCode: SpeechLangCode): string {
  if (!Number.isFinite(n) || n <= 0) return String(n);
  const u = UNIT_WORDS_BY_LANG[langCode];
  const intVal = Math.round(n);
  const parts: string[] = [];
  let rem = intVal;
  const crore = Math.floor(rem / 10000000);
  if (crore > 0) {
    parts.push(`${crore} ${u.crore}`);
    rem %= 10000000;
  }
  const lakh = Math.floor(rem / 100000);
  if (lakh > 0) {
    parts.push(`${lakh} ${u.lakh}`);
    rem %= 100000;
  }
  const thousand = Math.floor(rem / 1000);
  if (thousand > 0) {
    parts.push(`${thousand} ${u.thousand}`);
    rem %= 1000;
  }
  if (rem > 0 || parts.length === 0) {
    parts.push(`${rem}`);
  }
  return parts.join(' ');
}

const SPOKEN_TERM_MAP: Record<SpeechLangCode, Array<[RegExp, string]>> = {
  en: [
    [/\bCRM\b/g, 'sales CRM'],
    [/\bHQ\b/g, 'head office'],
  ],
  hi: [
    [/\bCRM\b/g, 'सीआरएम'],
    [/\bHQ\b/g, 'हेड ऑफिस'],
    [/\bHR\b/g, 'एचआर'],
    [/\bGST\b/g, 'जीएसटी'],
    [/\bProduction\b/gi, 'प्रोडक्शन'],
    [/\bSales\b/gi, 'सेल्स'],
    [/\bStaff\b/gi, 'स्टाफ'],
    [/\bAdmin\b/gi, 'एडमिन'],
    [/\bOwner\b/gi, 'ओनर'],
    [/\bShift\b/gi, 'शिफ्ट'],
    [/\bPlant\b/gi, 'प्लांट'],
    [/\bPune\b/gi, 'पुणे'],
    [/\bMumbai\b/gi, 'मुंबई'],
  ],
  mr: [
    [/\bCRM\b/g, 'सीआरएम'],
    [/\bHQ\b/g, 'मुख्य कार्यालय'],
    [/\bHR\b/g, 'एचआर'],
    [/\bGST\b/g, 'जीएसटी'],
    [/\bProduction\b/gi, 'प्रोडक्शन'],
    [/\bSales\b/gi, 'सेल्स'],
    [/\bStaff\b/gi, 'स्टाफ'],
    [/\bAdmin\b/gi, 'अॅडमिन'],
    [/\bOwner\b/gi, 'ओनर'],
    [/\bShift\b/gi, 'शिफ्ट'],
    [/\bPlant\b/gi, 'प्लांट'],
    [/\bPune\b/gi, 'पुणे'],
    [/\bMumbai\b/gi, 'मुंबई'],
  ],
  gu: [
    [/\bCRM\b/g, 'સીઆરએમ'],
    [/\bHQ\b/g, 'હેડ ઓફિસ'],
    [/\bHR\b/g, 'એચઆર'],
    [/\bGST\b/g, 'જીએસટી'],
    [/\bProduction\b/gi, 'પ્રોડક્શન'],
    [/\bSales\b/gi, 'સેલ્સ'],
    [/\bStaff\b/gi, 'સ્ટાફ'],
    [/\bAdmin\b/gi, 'એડમિન'],
    [/\bOwner\b/gi, 'ઓનર'],
    [/\bShift\b/gi, 'શિફ્ટ'],
    [/\bPlant\b/gi, 'પ્લાન્ટ'],
    [/\bPune\b/gi, 'પુણે'],
    [/\bMumbai\b/gi, 'મુંબઈ'],
  ],
};

function formatTextForIndianSpeech(text: string, langCode: SpeechLangCode = 'en'): string {
  const months = MONTH_NAMES_BY_LANG[langCode];
  const u = UNIT_WORDS_BY_LANG[langCode];
  let out = text
    .replace(/[*#_`]/g, '')
    // Convert YYYY-MM-DD dates into natural localized spoken dates
    .replace(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g, (_m, y, m, d) => {
      const month = months[Number(m) - 1] || m;
      return `${Number(d)} ${month} ${y}`;
    })
    // Convert Indian Rupee amounts (e.g. ₹30,75,000) into localized Indian Lakh/Crore speech
    .replace(/₹\s*([\d,]+(?:\.\d+)?)/g, (_m, numStr) => {
      const val = Number(String(numStr).replace(/,/g, ''));
      if (!Number.isFinite(val)) return `${u.rupees} ${numStr}`;
      return `${numberToIndianSpoken(val, langCode)} ${u.rupees}`;
    })
    .replace(/%/g, ` ${u.percent}`)
    .replace(/\b([A-Z]+)_([A-Z_]+)\b/g, (_m, a, b) => `${a} ${b.replace(/_/g, ' ')}`.toLowerCase())
    .replace(/\bhrs\b/gi, u.hours)
    .replace(/\bDEMO-(\d+)\b/gi, 'Demo $1');

  for (const [pattern, replacement] of SPOKEN_TERM_MAP[langCode]) {
    out = out.replace(pattern, replacement);
  }

  return out
    .replace(/[•|]/g, ', ')
    .replace(/\n+/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechChunks(text: string, maxLen = 175): string[] {
  const sentences = text.split(/(?<=[.?!।])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  for (const s of sentences) {
    if (s.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      for (let i = 0; i < s.length; i += maxLen) {
        chunks.push(s.slice(i, i + maxLen));
      }
    } else if ((current + ' ' + s).trim().length <= maxLen) {
      current = (current + ' ' + s).trim();
    } else {
      if (current) chunks.push(current);
      current = s;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function ChatChart({ chart }: { chart: AiChart }) {
  const total = chart.data.reduce((s, d) => s + Math.max(0, d.value), 0);
  if (total <= 0 || chart.data.length === 0) return null;

  if (chart.type === 'pie') {
    const size = 120;
    const r = 44;
    const cx = size / 2;
    const cy = size / 2;
    const circumference = 2 * Math.PI * r;
    let offset = 0;

    return (
      <div className="mt-2.5 rounded-lg border border-slate-200 bg-white p-3">
        <p className="mb-2 text-[11px] font-semibold text-slate-800">{chart.title}</p>
        <div className="flex items-center gap-3">
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
            <circle cx={cx} cy={cy} r={r} fill="none" stroke="#f1f5f9" strokeWidth="18" />
            {chart.data.map((d) => {
              const frac = Math.max(0, d.value) / total;
              const dash = frac * circumference;
              const strokeDasharray = `${dash} ${circumference - dash}`;
              const strokeDashoffset = -offset;
              offset += dash;
              return (
                <circle
                  key={d.label}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke={d.color}
                  strokeWidth="18"
                  strokeDasharray={strokeDasharray}
                  strokeDashoffset={strokeDashoffset}
                  transform={`rotate(-90 ${cx} ${cy})`}
                />
              );
            })}
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              className="fill-slate-800 text-[11px] font-bold"
            >
              {chart.unit === '₹' ? `₹${Math.round(total / 1000)}k` : total}
            </text>
          </svg>
          <div className="min-w-0 flex-1 space-y-1">
            {chart.data.map((d) => (
              <div key={d.label} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="flex items-center gap-1.5 truncate text-slate-600">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: d.color }}
                  />
                  <span className="truncate">{d.label}</span>
                </span>
                <span className="font-semibold text-slate-900">
                  {chart.unit ? `${chart.unit}${d.value.toLocaleString('en-IN')}` : d.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Bar chart
  const maxVal = Math.max(...chart.data.map((d) => d.value), 1);
  return (
    <div className="mt-2.5 rounded-lg border border-slate-200 bg-white p-3">
      <p className="mb-2 text-[11px] font-semibold text-slate-800">{chart.title}</p>
      <div className="space-y-1.5">
        {chart.data.map((d) => {
          const pct = Math.max(4, Math.round((d.value / maxVal) * 100));
          return (
            <div key={d.label} className="space-y-0.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="truncate text-slate-600">{d.label}</span>
                <span className="font-semibold text-slate-900">
                  {chart.unit ? `${chart.unit}${d.value.toLocaleString('en-IN')}` : d.value}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${pct}%`, backgroundColor: d.color }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AiChatbotWidget() {
  const { tenant } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [lang, setLang] = useState<'auto' | 'en' | 'hi' | 'gu' | 'mr'>('auto');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hello! I am your RBAC-protected Workspace AI Assistant. Ask me about attendance, employees, leaves, or CRM pipeline in English, Hindi, Gujarati, or Marathi.',
      language: 'en',
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, loading]);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const loadVoices = () => {
        const list = window.speechSynthesis.getVoices();
        if (list.length > 0) setVoices(list);
      };
      loadVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
        window.speechSynthesis.cancel();
      };
    }
    return undefined;
  }, []);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  if (!tenant) return null;

  const resolveAudioLocale = (msgLang?: string) => {
    if (lang !== 'auto') return LANG_SPEECH_MAP[lang] || 'en-IN';
    return LANG_SPEECH_MAP[msgLang || 'en'] || 'en-IN';
  };

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setSpeakingId(null);
  };

  const playBackendTts = async (
    msgId: string,
    cleanText: string,
    langCode: SpeechLangCode,
    onDone?: () => void
  ) => {
    const chunks = splitSpeechChunks(cleanText, 175);
    if (chunks.length === 0) {
      onDone?.();
      return;
    }
    setSpeakingId(msgId);
    try {
      for (const chunk of chunks) {
        const resp = await api.post(
          '/ai/tts',
          { text: chunk, lang: langCode },
          { responseType: 'blob' }
        );
        const url = URL.createObjectURL(resp.data as Blob);
        await new Promise<void>((resolve) => {
          const audio = new Audio(url);
          audioRef.current = audio;
          audio.onended = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          audio.onerror = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          audio.play().catch(() => {
            URL.revokeObjectURL(url);
            resolve();
          });
        });
        if (!audioRef.current) break; // stopped by user
      }
    } finally {
      setSpeakingId((prev) => (prev === msgId ? null : prev));
      onDone?.();
    }
  };

  const speakText = (msgId: string, text: string, msgLang?: string, onDone?: () => void) => {
    if (speakingId === msgId) {
      stopSpeaking();
      return;
    }
    stopSpeaking();

    const targetLocale = resolveAudioLocale(msgLang);
    const langCode = (targetLocale.split('-')[0] || 'en') as SpeechLangCode;
    const cleanText = formatTextForIndianSpeech(text, langCode);
    const availableVoices =
      typeof window !== 'undefined' && 'speechSynthesis' in window
        ? voices.length > 0
          ? voices
          : window.speechSynthesis.getVoices()
        : [];
    const chosenVoice = pickIndianVoice(availableVoices, targetLocale);

    // Use native browser SpeechSynthesis if a matching Indian/language voice exists;
    // otherwise fall back to backend Indian TTS so Marathi, Hindi, and Gujarati always speak cleanly.
    if (chosenVoice && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(cleanText);
      utter.lang = chosenVoice.lang || targetLocale;
      utter.voice = chosenVoice;
      utter.rate = 0.95;
      utter.pitch = 1.03;
      utter.onend = () => {
        setSpeakingId(null);
        onDone?.();
      };
      utter.onerror = () => {
        void playBackendTts(msgId, cleanText, langCode, onDone);
      };
      setSpeakingId(msgId);
      window.speechSynthesis.speak(utter);
      return;
    }

    void playBackendTts(msgId, cleanText, langCode, onDone);
  };

  const sendMessage = async (textOverride?: string) => {
    const q = (textOverride ?? input).trim();
    if (!q || loading) return;
    if (!textOverride) setInput('');

    const userMsg: ChatMsg = {
      id: 'u-' + Date.now(),
      role: 'user',
      content: q,
    };
    const nextHistory = [...messages.slice(-6), userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const resp = await api.post('/ai/ask', {
        message: q,
        language: lang === 'auto' ? undefined : lang,
        history: nextHistory,
      });
      const data = resp.data as {
        answer: string;
        language?: 'en' | 'hi' | 'gu' | 'mr';
        engine?: string;
        charts?: AiChart[];
      };
      const botMsg: ChatMsg = {
        id: 'a-' + Date.now(),
        role: 'assistant',
        content: data.answer,
        language: data.language,
        engine: data.engine,
        charts: data.charts,
      };
      setMessages((prev) => [...prev, botMsg]);
      if (autoSpeak) {
        speakText(botMsg.id, botMsg.content, botMsg.language);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: 'err-' + Date.now(),
          role: 'assistant',
          content: errorMessage(err, 'Could not reach AI Assistant.'),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const suggestions: string[] = [];
  if (tenant.enabledModules.includes('attendance')) {
    suggestions.push("Today's attendance summary", 'Pending leave requests');
  }
  if (tenant.enabledModules.includes('crm')) {
    suggestions.push('CRM leads funnel', 'Invoices & revenue due');
  }
  if (tenant.enabledModules.includes('employee')) {
    suggestions.push('Employees by department');
  }

  const isTeamChat = pathname.startsWith('/chat');

  return (
    <div className={`fixed right-5 z-50 no-print ${isTeamChat ? 'bottom-24' : 'bottom-5'}`}>
      {open && (
        <div className="relative mb-3 flex h-[570px] max-h-[82vh] w-[calc(100vw-2rem)] sm:w-[420px] flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_24px_60px_-15px_rgba(15,23,42,0.3)]">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#0b1120] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full shadow-inner"
                style={{
                  background:
                    'radial-gradient(circle at 30% 25%, #67e8f9 0%, #3b82f6 55%, #1e1b4b 100%)',
                }}
              >
                <Sparkles className="h-4 w-4 text-white" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold tracking-tight">Workspace AI</p>
                <p className="flex items-center gap-1 truncate text-[10px] text-slate-300">
                  <ShieldCheck className="h-3 w-3 text-emerald-400 shrink-0" />
                  {tenant.roleName} • {tenant.dataScope}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={lang}
                onChange={(e) => {
                  stopSpeaking();
                  setLang(e.target.value as typeof lang);
                }}
                title="Chatbot & Audio Language"
                aria-label="Chatbot & Audio Language"
                className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-slate-100 focus:outline-none"
              >
                <option value="auto" className="bg-slate-900">Auto (IN)</option>
                <option value="en" className="bg-slate-900">Indian EN</option>
                <option value="hi" className="bg-slate-900">हिन्दी</option>
                <option value="mr" className="bg-slate-900">मराठी</option>
                <option value="gu" className="bg-slate-900">ગુજરાતી</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (autoSpeak) stopSpeaking();
                  setAutoSpeak((v) => !v);
                }}
                title={autoSpeak ? 'Mute auto voice output' : 'Enable auto voice output'}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                {autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setOpen(false);
                }}
                aria-label="Close AI Assistant"
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-3.5">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
                    m.role === 'user'
                      ? 'bg-slate-900 text-white rounded-br-sm'
                      : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.content}</p>
                  {m.charts?.map((c, idx) => (
                    <ChatChart key={`${m.id}-c-${idx}`} chart={c} />
                  ))}
                  {m.role === 'assistant' && m.id !== 'welcome' && (
                    <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5 text-[10px] text-slate-400">
                      <span>{m.engine === 'nvidia' ? 'NVIDIA AI RAG' : 'RBAC Local RAG'}</span>
                      <button
                        type="button"
                        onClick={() => speakText(m.id, m.content, m.language)}
                        className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                      >
                        <Volume2 className="h-3 w-3" />
                        {speakingId === m.id ? 'Stop' : 'Listen'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Analyzing scoped workspace data...
              </div>
            )}
          </div>

          {/* Quick Suggestion Chips */}
          {suggestions.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto border-t border-slate-100 bg-white px-3 py-2">
              {suggestions.slice(0, 4).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => sendMessage(s)}
                  disabled={loading}
                  className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="border-t border-slate-200/80 bg-white p-2.5"
          >
            <div className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50/90 p-1 transition-colors focus-within:border-slate-400 focus-within:bg-white">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask anything in your scope..."
                className="h-8 flex-1 bg-transparent px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || loading}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white hover:bg-black disabled:opacity-35"
                aria-label="Send message"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Floating 3D Metallic/Glass Orb Button */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Open AI Assistant"
          title="AI Workspace Assistant"
          className="group relative flex h-14 w-14 items-center justify-center rounded-full transition-transform duration-200 hover:scale-105 active:scale-95 focus:outline-none"
          style={{
            background:
              'radial-gradient(circle at 30% 25%, #67e8f9 0%, #3b82f6 32%, #1e1b4b 78%, #020617 100%)',
            boxShadow:
              '0 12px 28px -4px rgba(30, 27, 75, 0.55), inset 0 3px 6px rgba(255, 255, 255, 0.55), inset 0 -6px 12px rgba(2, 6, 23, 0.8)',
          }}
        >
          {/* Specular 3D glass highlight */}
          <span
            className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-6 -rotate-12 rounded-full opacity-70"
            style={{
              background: 'linear-gradient(180deg, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0) 100%)',
            }}
          />
          {open ? (
            <X className="relative h-6 w-6 text-white drop-shadow" />
          ) : (
            <Bot className="relative h-6 w-6 text-white drop-shadow" />
          )}
        </button>
      </div>
    </div>
  );
}
