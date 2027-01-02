import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  CheckCheck,
  FileText,
  FolderOpen,
  FolderPlus,
  LogOut,
  Mail,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings2,
  Star,
  Tag,
  Timer,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from '../../components/EmployeeCard';
import { Modal, PageHeader, PasswordInput } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { formatInTimezone } from '../../lib/format';
import { t } from '../../lib/i18n';

interface MailAccount {
  id: number;
  email: string;
  display_name: string;
  provider: 'GMAIL' | 'GMAIL_OAUTH' | 'HOSTINGER' | 'OUTLOOK' | 'ZOHO' | 'CUSTOM' | 'LOCAL';
  smtp_host: string | null;
  smtp_port: number;
  smtp_user: string | null;
  is_connected: boolean;
}

interface MailThread {
  id: number;
  contact_name: string;
  contact_email: string;
  subject: string;
  lead_id: number | null;
  client_id: number | null;
  lead_status?: string | null;
  client_name?: string | null;
  tags: string[];
  unread_count: number;
  is_starred?: boolean | number;
  last_message_at: string;
  last_message?: string | null;
  attachment_count?: number;
}

interface MailAttachment {
  id: number;
  file_name: string;
  file_path: string;
  file_url: string;
  file_type: string | null;
  file_size: number;
  saved_document_id: number | null;
}

interface MailMessage {
  id: number;
  thread_id: number;
  direction: 'INBOUND' | 'OUTBOUND' | 'FOLLOWUP';
  sender_email: string;
  recipient_email: string;
  subject: string;
  body: string;
  reply_to_id: number | null;
  reply_to_body?: string | null;
  reply_to_sender?: string | null;
  followup_at?: string | null;
  smtp_status: string;
  is_starred?: boolean | number;
  created_at: string;
  attachments: MailAttachment[];
}

interface MailTemplate {
  id: number;
  title: string;
  subject: string;
  body: string;
}

interface CrmDoc {
  id: number;
  document_name: string;
  file_size: number;
}

interface CrmLeadOption {
  id: number;
  contact_person: string | null;
  email: string | null;
  company_name: string | null;
}

const PRESET_TAGS = ['Hot Lead', 'Proposal', 'Follow-up', 'VIP', 'Invoice', 'Support'];

const PROVIDER_PRESETS: Record<string, { host: string; port: number; label: string }> = {
  HOSTINGER: { host: 'smtp.hostinger.com', port: 465, label: 'Hostinger Mail (Email & Pass)' },
  ZOHO: { host: 'smtp.zoho.in', port: 465, label: 'Zoho Mail India' },
  OUTLOOK: { host: 'smtp.office365.com', port: 587, label: 'Outlook / Microsoft 365' },
  GMAIL: { host: 'smtp.gmail.com', port: 587, label: 'Gmail (App Password)' },
  CUSTOM: { host: '', port: 587, label: 'Custom Domain SMTP' },
  LOCAL: { host: '', port: 587, label: 'CRM Built-in Mail (No SMTP)' },
};

function formatBytes(bytes: number) {
  if (!bytes) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function cleanReadableMail(raw: string): string {
  if (!raw) return '';
  const hasHtmlOrEntities = /<[!a-z/][\s\S]*>|&(zwnj|nbsp|#\d+|#x[0-9a-f]+);/i.test(raw);
  const cleaned = hasHtmlOrEntities
    ? raw
        .replace(/<!DOCTYPE[^>]*>/gi, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<head[\s\S]*?<\/head>/gi, ' ')
        .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&(nbsp|zwnj|zwj|#847|#8203|#8204|#173);/gi, ' ')
        .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
    : raw;
  return cleaned
    .replace(/[\u034f\u200b-\u200f\ufeff]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function renderMailBody(raw: string, mine: boolean) {
  const text = cleanReadableMail(raw);
  const parts = text.split(/(https?:\/\/[^\s)>\]]+)/gi);
  return parts.map((part, idx) => {
    if (!/^https?:\/\//i.test(part)) return <React.Fragment key={idx}>{part}</React.Fragment>;
    let label = part;
    try {
      const u = new URL(part);
      label = part.length > 48 ? `${u.hostname.replace(/^www\./, '')} ↗` : part;
    } catch {
      label = part.length > 48 ? `${part.slice(0, 42)}… ↗` : part;
    }
    return (
      <a
        key={idx}
        href={part}
        target="_blank"
        rel="noreferrer"
        title={part}
        className={`inline-block underline underline-offset-2 font-medium ${
          mine ? 'text-sky-300 hover:text-sky-200' : 'text-blue-600 hover:text-blue-800'
        }`}
      >
        {label}
      </a>
    );
  });
}

export function CrmMailPage() {
  const { user, tenant } = useAuth();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const [account, setAccount] = useState<MailAccount | null>(null);
  const [loadingAccount, setLoadingAccount] = useState(true);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [oauthSetupUri, setOauthSetupUri] = useState<string | null>(null);

  const [loginForm, setLoginForm] = useState({
    email: user?.email || '',
    displayName: user?.fullName || '',
    provider: 'LOCAL' as MailAccount['provider'],
    smtpHost: '',
    smtpPort: 587,
    smtpUser: '',
    smtpPass: '',
    verifySmtp: false,
  });
  const [savingAccount, setSavingAccount] = useState(false);

  const [threads, setThreads] = useState<MailThread[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<MailMessage[]>([]);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'tag' | 'unread' | 'starred'>('newest');

  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<MailMessage | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [pickedDocs, setPickedDocs] = useState<CrmDoc[]>([]);
  const [sending, setSending] = useState(false);
  const [sendDelaySec, setSendDelaySec] = useState<number>(20);
  const [pendingSend, setPendingSend] = useState<{
    threadId: number;
    subject: string;
    body: string;
    replyTo: MailMessage | null;
    files: File[];
    pickedDocs: CrmDoc[];
    secondsLeft: number;
  } | null>(null);

  const [templates, setTemplates] = useState<MailTemplate[]>([]);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [tplTarget, setTplTarget] = useState<'thread' | 'new' | 'bulk'>('thread');
  const [editingTpl, setEditingTpl] = useState<MailTemplate | null>(null);
  const [tplForm, setTplForm] = useState({ title: '', subject: '', body: '' });
  const [syncing, setSyncing] = useState(false);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkSelectedEmails, setBulkSelectedEmails] = useState<string[]>([]);
  const [bulkCustomEmails, setBulkCustomEmails] = useState('');
  const [bulkForm, setBulkForm] = useState({ subject: '', body: '', tags: 'Bulk Campaign' });
  const [bulkFiles, setBulkFiles] = useState<File[]>([]);
  const [bulkDocIds, setBulkDocIds] = useState<number[]>([]);
  const [sendingBulk, setSendingBulk] = useState(false);

  const [crmDocs, setCrmDocs] = useState<CrmDoc[]>([]);
  const [leads, setLeads] = useState<CrmLeadOption[]>([]);
  const [docPickerOpen, setDocPickerOpen] = useState(false);
  const [newMailOpen, setNewMailOpen] = useState(false);
  const [newMail, setNewMail] = useState({ toEmail: '', contactName: '', subject: '', body: '', tags: '' });
  const [newMailFiles, setNewMailFiles] = useState<File[]>([]);

  const [followupOpen, setFollowupOpen] = useState(false);
  const [followupForm, setFollowupForm] = useState({ followupAt: '', note: '' });

  const [tagsOpen, setTagsOpen] = useState(false);
  const [customTag, setCustomTag] = useState('');

  const loadAccount = async () => {
    try {
      const res = await api.get('/crm/mail/account');
      setAccount(res.data);
      if (res.data) {
        setLoginForm({
          email: res.data.email,
          displayName: res.data.display_name,
          provider: res.data.provider,
          smtpHost: res.data.smtp_host || '',
          smtpPort: res.data.smtp_port || 587,
          smtpUser: res.data.smtp_user || '',
          smtpPass: '',
          verifySmtp: false,
        });
      }
    } catch (err) {
      toast(errorMessage(err, t('Failed to load mail account')), 'error');
    } finally {
      setLoadingAccount(false);
    }
  };

  const loadThreads = async () => {
    const res = await api.get('/crm/mail/threads', {
      params: {
        search: search || undefined,
        tag: tagFilter || undefined,
        starred: starredOnly ? '1' : undefined,
        sort: sortBy,
      },
    });
    setThreads(res.data);
  };

  const loadTemplates = async () => {
    const res = await api.get('/crm/mail/templates').catch(() => ({ data: [] }));
    setTemplates(res.data || []);
  };

  const loadMessages = async (threadId: number) => {
    const res = await api.get(`/crm/mail/threads/${threadId}/messages`);
    setMessages(res.data);
    setThreads((prev) => prev.map((th) => (th.id === threadId ? { ...th, unread_count: 0 } : th)));
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  };

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('connected') === 'gmail') {
      toast(t('Gmail connected via OAuth 2.0'), 'success');
      window.history.replaceState({}, '', '/crm/mail');
    } else if (q.get('oauth_error')) {
      toast(t('Google OAuth sign-in was cancelled or failed'), 'error');
      window.history.replaceState({}, '', '/crm/mail');
    }
    loadAccount();
    loadTemplates();
    api.get('/crm/documents').then((r) => setCrmDocs(r.data || [])).catch(() => {});
    api.get('/crm/leads').then((r) => setLeads(r.data || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!account) return;
    loadThreads();
  }, [account, search, tagFilter, starredOnly, sortBy]);

  useEffect(() => {
    if (!activeId) return;
    const th = threads.find((x) => x.id === activeId);
    if (th && !subject) setSubject(`Re: ${th.subject}`);
    loadMessages(activeId);
  }, [activeId]);

  const activeThread = useMemo(() => threads.find((x) => x.id === activeId) || null, [threads, activeId]);

  const allTags = useMemo(() => {
    const set = new Set<string>(PRESET_TAGS);
    threads.forEach((th) => th.tags.forEach((tg) => set.add(tg)));
    return Array.from(set);
  }, [threads]);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAccount(true);
    try {
      const res = await api.post('/crm/mail/account', loginForm);
      setAccount(res.data);
      setAccountModalOpen(false);
      toast(t('Mail account connected'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Mail login failed')), 'error');
    } finally {
      setSavingAccount(false);
    }
  };

  const handleDisconnect = async () => {
    await api.delete('/crm/mail/account');
    setAccount(null);
    setThreads([]);
    setActiveId(null);
    setAccountModalOpen(false);
    toast(t('Mail account signed out'), 'success');
  };

  const dispatchThreadSend = async (payload: {
    threadId: number;
    subject: string;
    body: string;
    replyTo: MailMessage | null;
    files: File[];
    pickedDocs: CrmDoc[];
  }) => {
    setSending(true);
    try {
      const fd = new FormData();
      fd.append('threadId', String(payload.threadId));
      fd.append('subject', payload.subject);
      fd.append('body', payload.body);
      if (payload.replyTo) fd.append('replyToId', String(payload.replyTo.id));
      if (payload.pickedDocs.length > 0) {
        fd.append('existingDocIds', JSON.stringify(payload.pickedDocs.map((d) => d.id)));
      }
      payload.files.forEach((f) => fd.append('files', f));

      await api.post('/crm/mail/send', fd);
      await Promise.all([loadMessages(payload.threadId), loadThreads()]);
    } catch (err) {
      toast(errorMessage(err, t('Failed to send mail')), 'error');
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (!pendingSend) return;
    if (pendingSend.secondsLeft <= 0) {
      const snapshot = pendingSend;
      setPendingSend(null);
      void dispatchThreadSend(snapshot);
      return;
    }
    const timer = setTimeout(() => {
      setPendingSend((prev) => (prev ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [pendingSend]);

  const handleSendInThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !body.trim() || pendingSend) return;
    const payload = {
      threadId: activeThread.id,
      subject: subject.trim() || `Re: ${activeThread.subject}`,
      body: body.trim(),
      replyTo,
      files: [...files],
      pickedDocs: [...pickedDocs],
    };
    setBody('');
    setReplyTo(null);
    setFiles([]);
    setPickedDocs([]);

    if (sendDelaySec > 0) {
      setPendingSend({ ...payload, secondsLeft: sendDelaySec });
    } else {
      await dispatchThreadSend(payload);
    }
  };

  const handleCancelPendingSend = () => {
    if (!pendingSend) return;
    setSubject(pendingSend.subject);
    setBody(pendingSend.body);
    setReplyTo(pendingSend.replyTo);
    setFiles(pendingSend.files);
    setPickedDocs(pendingSend.pickedDocs);
    setPendingSend(null);
    toast(t('Mail sending cancelled'), 'info');
  };

  const toggleThreadStar = async (threadId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await api.patch(`/crm/mail/threads/${threadId}/star`);
    setThreads((prev) => prev.map((th) => (th.id === threadId ? { ...th, is_starred: res.data.is_starred } : th)));
  };

  const toggleMessageStar = async (msgId: number) => {
    const res = await api.patch(`/crm/mail/messages/${msgId}/star`);
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, is_starred: res.data.is_starred } : m)));
  };

  const handleSendNewMail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const fd = new FormData();
      fd.append('toEmail', newMail.toEmail.trim());
      if (newMail.contactName.trim()) fd.append('contactName', newMail.contactName.trim());
      fd.append('subject', newMail.subject.trim());
      fd.append('body', newMail.body.trim());
      if (newMail.tags.trim()) {
        fd.append(
          'tags',
          JSON.stringify(
            newMail.tags
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          )
        );
      }
      newMailFiles.forEach((f) => fd.append('files', f));
      const res = await api.post('/crm/mail/send', fd);
      setNewMailOpen(false);
      setNewMail({ toEmail: '', contactName: '', subject: '', body: '', tags: '' });
      setNewMailFiles([]);
      await loadThreads();
      setActiveId(res.data.threadId);
      toast(t('Mail sent'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Failed to send mail')), 'error');
    } finally {
      setSending(false);
    }
  };

  const handleSaveToCrm = async (att: MailAttachment) => {
    try {
      const res = await api.post(`/crm/mail/attachments/${att.id}/save-to-crm`, { visibility: 'INTERNAL' });
      toast(t('Saved to CRM Documents'), 'success');
      setMessages((prev) =>
        prev.map((m) => ({
          ...m,
          attachments: m.attachments.map((a) =>
            a.id === att.id ? { ...a, saved_document_id: res.data.documentId } : a
          ),
        }))
      );
      api.get('/crm/documents').then((r) => setCrmDocs(r.data || [])).catch(() => {});
    } catch (err) {
      toast(errorMessage(err, t('Failed to save document')), 'error');
    }
  };

  const handleToggleTag = async (tag: string) => {
    if (!activeThread) return;
    const exists = activeThread.tags.includes(tag);
    const next = exists ? activeThread.tags.filter((x) => x !== tag) : [...activeThread.tags, tag];
    try {
      await api.patch(`/crm/mail/threads/${activeThread.id}/tags`, { tags: next });
      setThreads((prev) => prev.map((th) => (th.id === activeThread.id ? { ...th, tags: next } : th)));
    } catch (err) {
      toast(errorMessage(err, t('Failed to update tags')), 'error');
    }
  };

  const handleAddFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread) return;
    try {
      await api.post(`/crm/mail/threads/${activeThread.id}/followup`, {
        followupAt: followupForm.followupAt,
        note: followupForm.note,
      });
      setFollowupOpen(false);
      setFollowupForm({ followupAt: '', note: '' });
      await Promise.all([loadMessages(activeThread.id), loadThreads()]);
      toast(t('Follow-up scheduled'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Failed to schedule follow-up')), 'error');
    }
  };

  if (loadingAccount) {
    return <div className="p-6 text-xs text-slate-500">{t('Loading...')}</div>;
  }

  // ---- MAIL LOGIN SCREEN ----
  if (!account) {
    return (
      <div className="mx-auto max-w-lg py-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">{t('CRM Mail Login')}</h1>
              <p className="text-xs text-slate-500">
                {t('Sign in to send multi-document mails, reply like WhatsApp, tag threads, and add follow-ups.')}
              </p>
            </div>
          </div>

          <div className="mb-4 space-y-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await api.get('/crm/mail/oauth/google/start');
                  if (res.data.configured && res.data.url) {
                    window.location.href = res.data.url;
                  } else {
                    setOauthSetupUri(res.data.redirectUri || 'http://localhost:4000/api/crm/mail/oauth/google/callback');
                  }
                } catch (err) {
                  toast(errorMessage(err, t('Could not start Google OAuth')), 'error');
                }
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-900 shadow-sm hover:bg-slate-50"
            >
              <Mail className="h-4 w-4 text-rose-600" />
              {t('Continue with Google (Gmail OAuth 2.0)')}
            </button>
            <p className="text-center text-[10px] text-slate-400">
              {t('Google Cloud Authorized Redirect URI:')}{' '}
              <span className="font-mono select-all text-slate-500">
                {(import.meta.env.VITE_API_URL ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '') : window.location.origin)}/api/crm/mail/oauth/google/callback
              </span>
            </p>
            {oauthSetupUri && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-[11px] text-blue-950">
                <p className="font-semibold">{t('Enable 1-Click Google OAuth in backend/.env:')}</p>
                <p className="mt-1 font-mono break-all">
                  GOOGLE_CLIENT_ID=...<br />
                  GOOGLE_CLIENT_SECRET=...<br />
                  GOOGLE_REDIRECT_URI={oauthSetupUri}
                </p>
                <p className="mt-1 text-blue-800">
                  {t('Or select Hostinger Mail / Zoho / CRM Built-in Mail below to connect with Email & Password.')}
                </p>
              </div>
            )}
            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200" />
              <span className="mx-3 shrink-0 text-[10px] uppercase tracking-wider text-slate-400">
                {t('or connect Hostinger / Business Email')}
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>
          </div>

          <form onSubmit={handleSaveAccount} className="space-y-3.5 text-xs">
            <div>
              <label className="mb-1 block font-medium text-slate-700">{t('Mail Provider')}</label>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(PROVIDER_PRESETS).map(([key, cfg]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      setLoginForm({
                        ...loginForm,
                        provider: key as MailAccount['provider'],
                        smtpHost: cfg.host,
                        smtpPort: cfg.port,
                      })
                    }
                    className={`rounded-lg border px-2.5 py-2 text-left font-medium transition-colors ${
                      loginForm.provider === key
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {cfg.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">{t('Email Address')}</label>
                <input
                  type="email"
                  required
                  value={loginForm.email}
                  onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                  placeholder="sales@company.in"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">{t('Sender Name')}</label>
                <input
                  required
                  value={loginForm.displayName}
                  onChange={(e) => setLoginForm({ ...loginForm, displayName: e.target.value })}
                  placeholder="Sales Team"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
            </div>

            {loginForm.provider !== 'LOCAL' && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-medium text-slate-700">{t('SMTP Host')}</label>
                    <input
                      value={loginForm.smtpHost}
                      onChange={(e) => setLoginForm({ ...loginForm, smtpHost: e.target.value })}
                      placeholder="smtp.gmail.com"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">{t('Port')}</label>
                    <input
                      type="number"
                      value={loginForm.smtpPort}
                      onChange={(e) => setLoginForm({ ...loginForm, smtpPort: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                    />
                  </div>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">{t('SMTP Username')}</label>
                    <input
                      value={loginForm.smtpUser}
                      onChange={(e) => setLoginForm({ ...loginForm, smtpUser: e.target.value })}
                      placeholder={loginForm.email || 'user@company.in'}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-700">{t('App Password')}</label>
                    <PasswordInput
                      value={loginForm.smtpPass}
                      onChange={(e) => setLoginForm({ ...loginForm, smtpPass: e.target.value })}
                      placeholder="••••••••••••"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-slate-600">
                  <input
                    type="checkbox"
                    checked={loginForm.verifySmtp}
                    onChange={(e) => setLoginForm({ ...loginForm, verifySmtp: e.target.checked })}
                  />
                  {t('Verify SMTP login before connecting')}
                </label>
                {loginForm.provider === 'GMAIL' && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                    {t('Gmail requires a 16-character App Password (Google Account → Security → 2-Step Verification → App Passwords), or switch to "CRM Built-in Mail" above to test without SMTP.')}
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={savingAccount}
              className="w-full rounded-lg bg-slate-900 py-2.5 font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {savingAccount ? t('Connecting...') : t('Sign In to CRM Mail')}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('CRM Mail')}
        subtitle={`${account.display_name} (${account.email})`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {account.provider === 'GMAIL_OAUTH' && (
              <button
                onClick={async () => {
                  setSyncing(true);
                  try {
                    const res = await api.post('/crm/mail/sync');
                    toast(t('Synced {n} recent mail(s)', { n: String(res.data.imported || 0) }), 'success');
                    loadThreads();
                  } catch (err) {
                    toast(errorMessage(err, t('Sync failed')), 'error');
                  } finally {
                    setSyncing(false);
                  }
                }}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? t('Syncing...') : t('Sync Gmail (50)')}
              </button>
            )}
            <button
              onClick={() => {
                setTplTarget('thread');
                setTemplatesOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileText className="h-3.5 w-3.5" /> {t('Templates')}
            </button>
            <button
              onClick={() => setAccountModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Settings2 className="h-3.5 w-3.5" /> {t('Mail Login')}
            </button>
            <button
              onClick={() => setBulkOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Users className="h-3.5 w-3.5" /> {t('Bulk Mail')}
            </button>
            <button
              onClick={() => setNewMailOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" /> {t('New Mail')}
            </button>
          </div>
        }
      />

      {/* WhatsApp-Style Mail Shell */}
      <div className="grid h-[calc(100vh-11.5rem)] min-h-[540px] overflow-hidden rounded-2xl border border-slate-200 bg-white lg:grid-cols-[340px_1fr]">
        {/* Left Thread List */}
        <aside
          className={`flex min-h-0 h-full flex-col overflow-hidden border-r border-slate-200 bg-white ${
            activeId ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="space-y-2.5 border-b border-slate-200 p-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('Search mail, contact, or tag...')}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setStarredOnly((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  starredOnly
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Star className={`h-3 w-3 ${starredOnly ? 'fill-amber-400 text-amber-500' : ''}`} />
                {t('Starred')}
              </button>
              <select
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                className="flex-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-700"
              >
                <option value="">{t('All Tags')}</option>
                {allTags.map((tg) => (
                  <option key={tg} value={tg}>
                    #{tg}
                  </option>
                ))}
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-700"
              >
                <option value="newest">{t('Newest')}</option>
                <option value="oldest">{t('Oldest')}</option>
                <option value="starred">{t('Starred First')}</option>
                <option value="tag">{t('Sort by Tag')}</option>
                <option value="unread">{t('Unread First')}</option>
              </select>
            </div>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
            {threads.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">{t('No mail threads found')}</div>
            ) : (
              threads.map((th) => {
                const selected = th.id === activeId;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => {
                      setActiveId(th.id);
                      setSubject(`Re: ${th.subject}`);
                      setReplyTo(null);
                    }}
                    className={`flex w-full items-start gap-3 p-3 text-left transition-colors ${
                      selected ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <Avatar name={th.contact_name} className="h-10 w-10 shrink-0 text-xs" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-slate-900">{th.contact_name}</p>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => toggleThreadStar(th.id, e)}
                            title={th.is_starred ? t('Unstar') : t('Star')}
                            className="p-0.5 text-slate-400 hover:text-amber-500"
                          >
                            <Star className={`h-3.5 w-3.5 ${th.is_starred ? 'fill-amber-400 text-amber-500' : ''}`} />
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {formatInTimezone(th.last_message_at, tenant?.timezone, { timeStyle: 'short' })}
                          </span>
                        </div>
                      </div>
                      <p className="truncate text-[11px] font-medium text-slate-700">{th.subject}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {cleanReadableMail(th.last_message || '') || th.contact_email}
                      </p>
                      {th.tags.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {th.tags.slice(0, 3).map((tg) => (
                            <span
                              key={tg}
                              className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-medium text-slate-700"
                            >
                              {tg}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    {th.unread_count > 0 && (
                      <span className="mt-1 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {th.unread_count}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right WhatsApp-Style Chat View */}
        <section className={`flex min-h-0 h-full flex-col overflow-hidden bg-slate-50 ${activeId ? 'flex' : 'hidden lg:flex'}`}>
          {!activeThread ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-slate-400">
              <Mail className="mb-2 h-10 w-10 text-slate-300" />
              <p className="text-sm font-medium text-slate-600">{t('Select a mail conversation')}</p>
              <p className="mt-1 text-xs">{t('Reply, attach multiple documents, tag threads, or add follow-ups.')}</p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveId(null)}
                    className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <Avatar name={activeThread.contact_name} className="h-9 w-9 text-xs" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900">{activeThread.contact_name}</p>
                      {activeThread.lead_status && (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                          {activeThread.lead_status}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-slate-500">
                      {activeThread.contact_email} · {activeThread.subject}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {activeThread.tags.map((tg) => (
                    <span
                      key={tg}
                      className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700"
                    >
                      #{tg}
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={() => setTagsOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Tag className="h-3 w-3" /> {t('Tags')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFollowupOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
                  >
                    <CalendarPlus className="h-3 w-3" /> {t('Add Follow-up')}
                  </button>
                </div>
              </header>

              {/* Messages */}
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                {messages.map((m) => {
                  if (m.direction === 'FOLLOWUP') {
                    return (
                      <div key={m.id} className="flex justify-center">
                        <div className="rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-[11px] text-amber-900">
                          <span className="font-semibold">{t('Follow-up')}:</span> {m.body}
                          {m.followup_at && (
                            <span className="ml-1.5 text-amber-700">
                              ({formatInTimezone(m.followup_at, tenant?.timezone, { dateStyle: 'medium', timeStyle: 'short' })})
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  }
                  const mine = m.direction === 'OUTBOUND';
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-2.5 shadow-sm sm:max-w-[70%] ${
                          mine
                            ? 'rounded-br-sm bg-slate-900 text-white'
                            : 'rounded-bl-sm border border-slate-200 bg-white text-slate-900'
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-3 text-[10px] opacity-70">
                          <span className="font-medium">{m.subject}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTo(m);
                              setSubject(m.subject.startsWith('Re:') ? m.subject : `Re: ${m.subject}`);
                            }}
                            className="inline-flex items-center gap-0.5 hover:underline"
                          >
                            <Reply className="h-3 w-3" /> {t('Reply')}
                          </button>
                        </div>

                        {m.reply_to_body && (
                          <div
                            className={`mb-2 rounded-lg border-l-2 px-2.5 py-1 text-[11px] ${
                              mine ? 'border-white/50 bg-white/10 text-white/80' : 'border-slate-400 bg-slate-100 text-slate-600'
                            }`}
                          >
                            <p className="truncate font-medium">{m.reply_to_sender}</p>
                            <p className="truncate">{m.reply_to_body}</p>
                          </div>
                        )}

                        <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-xs leading-relaxed">
                          {renderMailBody(m.body, mine)}
                        </p>

                        {m.attachments.length > 0 && (
                          <div className="mt-2.5 space-y-1.5">
                            {m.attachments.map((att) => (
                              <div
                                key={att.id}
                                className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11px] ${
                                  mine ? 'bg-white/10 text-white' : 'border border-slate-200 bg-slate-50 text-slate-800'
                                }`}
                              >
                                <a
                                  href={att.file_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="min-w-0 flex-1 truncate font-medium hover:underline"
                                >
                                  {att.file_name} ({formatBytes(att.file_size)})
                                </a>
                                {att.saved_document_id ? (
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                                    <Check className="h-3 w-3" /> {t('Saved')}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleSaveToCrm(att)}
                                    className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium ${
                                      mine
                                        ? 'bg-white/20 text-white hover:bg-white/30'
                                        : 'bg-slate-900 text-white hover:bg-slate-800'
                                    }`}
                                  >
                                    <FolderPlus className="h-3 w-3" /> {t('Save to CRM')}
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="mt-1.5 flex items-center justify-end gap-1.5 text-[10px] opacity-75">
                          <button
                            type="button"
                            onClick={() => toggleMessageStar(m.id)}
                            title={m.is_starred ? t('Unstar message') : t('Star message')}
                            className="hover:opacity-100"
                          >
                            <Star className={`h-3 w-3 ${m.is_starred ? 'fill-amber-400 text-amber-400' : ''}`} />
                          </button>
                          <span>{formatInTimezone(m.created_at, tenant?.timezone, { timeStyle: 'short' })}</span>
                          {mine && <CheckCheck className="h-3 w-3" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {/* WhatsApp-Style Composer */}
              <form onSubmit={handleSendInThread} className="border-t border-slate-200 bg-white p-3">
                {pendingSend && (
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Timer className="h-4 w-4 text-amber-600" />
                      {t('Sending mail in {n}s...', { n: String(pendingSend.secondsLeft) })}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const snap = pendingSend;
                          setPendingSend(null);
                          void dispatchThreadSend(snap);
                        }}
                        className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                      >
                        {t('Send Now')}
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelPendingSend}
                        className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700"
                      >
                        {t('Cancel Send')}
                      </button>
                    </div>
                  </div>
                )}
                {replyTo && (
                  <div className="mb-2 flex items-center justify-between rounded-lg border-l-4 border-slate-900 bg-slate-100 px-3 py-1.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800">{t('Replying to')} {replyTo.sender_email}</p>
                      <p className="truncate text-[11px] text-slate-500">{replyTo.body}</p>
                    </div>
                    <button type="button" onClick={() => setReplyTo(null)} className="p-1 text-slate-500">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {(files.length > 0 || pickedDocs.length > 0) && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {files.map((f, idx) => (
                      <span
                        key={`${f.name}-${idx}`}
                        className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700"
                      >
                        <Paperclip className="h-3 w-3" />
                        {f.name}
                        <button type="button" onClick={() => setFiles(files.filter((_, i) => i !== idx))}>
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                    {pickedDocs.map((d) => (
                      <span
                        key={d.id}
                        className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] text-blue-700"
                      >
                        <FolderOpen className="h-3 w-3" />
                        {d.document_name}
                        <button type="button" onClick={() => setPickedDocs(pickedDocs.filter((x) => x.id !== d.id))}>
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={t('Subject')}
                  className="mb-2 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
                />

                <div className="flex items-end gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const list = Array.from(e.target.files || []);
                      if (list.length) setFiles((prev) => [...prev, ...list]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title={t('Attach multiple documents')}
                    className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocPickerOpen(true)}
                    title={t('Attach from CRM Documents')}
                    className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50"
                  >
                    <FolderOpen className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTplTarget('thread');
                      setTemplatesOpen(true);
                    }}
                    title={t('Insert Mail Template')}
                    className="rounded-xl border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-50"
                  >
                    <FileText className="h-4 w-4" />
                  </button>
                  <textarea
                    rows={2}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder={t('Write a mail reply...')}
                    className="flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                  <select
                    value={sendDelaySec}
                    onChange={(e) => setSendDelaySec(Number(e.target.value))}
                    title={t('Cancel mail delay')}
                    className="rounded-xl border border-slate-200 bg-white px-2 py-2.5 text-[11px] font-medium text-slate-700"
                  >
                    <option value={20}>20s</option>
                    <option value={10}>10s</option>
                    <option value={5}>5s</option>
                    <option value={30}>30s</option>
                    <option value={0}>{t('Instant')}</option>
                  </select>
                  <button
                    type="submit"
                    disabled={sending || Boolean(pendingSend) || !body.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" />
                    <span className="hidden sm:inline">{sending ? t('Sending...') : t('Send')}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>

      {/* New Mail Modal */}
      <Modal open={newMailOpen} onClose={() => setNewMailOpen(false)} title={t('Compose New Mail')}>
        <form onSubmit={handleSendNewMail} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('To Email')}</label>
            <input
              type="email"
              required
              list="crm-lead-emails"
              value={newMail.toEmail}
              onChange={(e) => setNewMail({ ...newMail, toEmail: e.target.value })}
              placeholder="client@company.in"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
            <datalist id="crm-lead-emails">
              {leads
                .filter((l) => l.email)
                .map((l) => (
                  <option key={l.id} value={l.email!}>
                    {l.contact_person || l.company_name} {l.company_name ? `(${l.company_name})` : ''}
                  </option>
                ))}
            </datalist>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">{t('Contact Name')}</label>
              <input
                value={newMail.contactName}
                onChange={(e) => setNewMail({ ...newMail, contactName: e.target.value })}
                placeholder={t('Optional')}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">{t('Tags (comma separated)')}</label>
              <input
                value={newMail.tags}
                onChange={(e) => setNewMail({ ...newMail, tags: e.target.value })}
                placeholder="Hot Lead, Proposal"
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Subject')}</label>
            <input
              required
              value={newMail.subject}
              onChange={(e) => setNewMail({ ...newMail, subject: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Message')}</label>
            <textarea
              required
              rows={4}
              value={newMail.body}
              onChange={(e) => setNewMail({ ...newMail, body: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Attach Multiple Documents')}</label>
            <input
              type="file"
              multiple
              onChange={(e) => setNewMailFiles(Array.from(e.target.files || []))}
              className="w-full text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewMailOpen(false)} className="rounded-lg border border-slate-200 px-3 py-1.5">
              {t('Cancel')}
            </button>
            <button type="submit" disabled={sending} className="rounded-lg bg-slate-900 px-4 py-1.5 font-medium text-white">
              {sending ? t('Sending...') : t('Send Mail')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Follow-up Modal */}
      <Modal open={followupOpen} onClose={() => setFollowupOpen(false)} title={t('Add Mail Follow-up')}>
        <form onSubmit={handleAddFollowup} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Follow-up Date & Time')}</label>
            <input
              type="datetime-local"
              required
              value={followupForm.followupAt}
              onChange={(e) => setFollowupForm({ ...followupForm, followupAt: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Follow-up Note')}</label>
            <textarea
              required
              rows={3}
              value={followupForm.note}
              onChange={(e) => setFollowupForm({ ...followupForm, note: e.target.value })}
              placeholder={t('e.g. Call client to confirm proposal pricing')}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFollowupOpen(false)} className="rounded-lg border border-slate-200 px-3 py-1.5">
              {t('Cancel')}
            </button>
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-1.5 font-medium text-white">
              {t('Save Follow-up')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Tags Modal */}
      <Modal open={tagsOpen} onClose={() => setTagsOpen(false)} title={t('Tag Mail Thread')}>
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {allTags.map((tg) => {
              const active = activeThread?.tags.includes(tg);
              return (
                <button
                  key={tg}
                  type="button"
                  onClick={() => handleToggleTag(tg)}
                  className={`rounded-full px-3 py-1 font-medium transition-colors ${
                    active ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  #{tg}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
            <input
              value={customTag}
              onChange={(e) => setCustomTag(e.target.value)}
              placeholder={t('New custom tag...')}
              className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5"
            />
            <button
              type="button"
              onClick={() => {
                if (!customTag.trim()) return;
                handleToggleTag(customTag.trim());
                setCustomTag('');
              }}
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white"
            >
              {t('Add')}
            </button>
          </div>
        </div>
      </Modal>

      {/* CRM Document Picker Modal */}
      <Modal open={docPickerOpen} onClose={() => setDocPickerOpen(false)} title={t('Attach from CRM Documents')}>
        <div className="max-h-72 space-y-1.5 overflow-y-auto text-xs">
          {crmDocs.length === 0 ? (
            <p className="text-slate-500">{t('No CRM documents uploaded yet.')}</p>
          ) : (
            crmDocs.map((d) => {
              const selected = pickedDocs.some((x) => x.id === d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() =>
                    setPickedDocs(selected ? pickedDocs.filter((x) => x.id !== d.id) : [...pickedDocs, d])
                  }
                  className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left ${
                    selected ? 'border-slate-900 bg-slate-100' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate font-medium text-slate-800">{d.document_name}</span>
                  <span className="text-[11px] text-slate-500">{formatBytes(d.file_size)}</span>
                </button>
              );
            })
          )}
        </div>
      </Modal>

      {/* Mail Account Settings / Logout Modal */}
      <Modal open={accountModalOpen} onClose={() => setAccountModalOpen(false)} title={t('Mail Account Settings')}>
        <form onSubmit={handleSaveAccount} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">{t('Email Address')}</label>
              <input
                type="email"
                required
                value={loginForm.email}
                onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">{t('Sender Name')}</label>
              <input
                required
                value={loginForm.displayName}
                onChange={(e) => setLoginForm({ ...loginForm, displayName: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-1.5 font-medium text-rose-700 hover:bg-rose-50"
            >
              <LogOut className="h-3.5 w-3.5" /> {t('Sign Out Mail')}
            </button>
            <button type="submit" disabled={savingAccount} className="rounded-lg bg-slate-900 px-4 py-1.5 font-medium text-white">
              {savingAccount ? t('Saving...') : t('Update')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Mail Templates Modal */}
      <Modal open={templatesOpen} onClose={() => setTemplatesOpen(false)} title={t('Mail Templates')}>
        <div className="space-y-4 text-xs">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                if (editingTpl) {
                  await api.patch(`/crm/mail/templates/${editingTpl.id}`, tplForm);
                  toast(t('Template updated'), 'success');
                } else {
                  await api.post('/crm/mail/templates', tplForm);
                  toast(t('Template created'), 'success');
                }
                setEditingTpl(null);
                setTplForm({ title: '', subject: '', body: '' });
                loadTemplates();
              } catch (err) {
                toast(errorMessage(err, t('Failed to save template')), 'error');
              }
            }}
            className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3"
          >
            <p className="font-semibold text-slate-900">
              {editingTpl ? t('Edit Template') : t('Create New Template')}
            </p>
            <input
              required
              value={tplForm.title}
              onChange={(e) => setTplForm({ ...tplForm, title: e.target.value })}
              placeholder={t('Template Name (e.g. Proposal Follow-up)')}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5"
            />
            <input
              required
              value={tplForm.subject}
              onChange={(e) => setTplForm({ ...tplForm, subject: e.target.value })}
              placeholder={t('Email Subject')}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5"
            />
            <textarea
              required
              rows={3}
              value={tplForm.body}
              onChange={(e) => setTplForm({ ...tplForm, body: e.target.value })}
              placeholder={t('Email Body...')}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5"
            />
            <div className="flex justify-end gap-2">
              {editingTpl && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTpl(null);
                    setTplForm({ title: '', subject: '', body: '' });
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5"
                >
                  {t('Cancel')}
                </button>
              )}
              <button type="submit" className="rounded-lg bg-slate-900 px-3.5 py-1.5 font-medium text-white">
                {editingTpl ? t('Update Template') : t('Save Template')}
              </button>
            </div>
          </form>

          <div className="max-h-60 space-y-2 overflow-y-auto">
            {templates.map((tpl) => (
              <div key={tpl.id} className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-slate-900">{tpl.title}</p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (tplTarget === 'new') {
                          setNewMail((prev) => ({ ...prev, subject: tpl.subject, body: tpl.body }));
                        } else if (tplTarget === 'bulk') {
                          setBulkForm((prev) => ({ ...prev, subject: tpl.subject, body: tpl.body }));
                        } else {
                          setSubject(tpl.subject);
                          setBody(tpl.body);
                        }
                        setTemplatesOpen(false);
                        toast(t('Template inserted — you can edit before sending'), 'success');
                      }}
                      className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                    >
                      {t('Use')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTpl(tpl);
                        setTplForm({ title: tpl.title, subject: tpl.subject, body: tpl.body });
                      }}
                      className="rounded-lg border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                      title={t('Edit')}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.delete(`/crm/mail/templates/${tpl.id}`);
                        loadTemplates();
                      }}
                      className="rounded-lg border border-slate-200 p-1 text-rose-600 hover:bg-rose-50"
                      title={t('Delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-[11px] font-medium text-slate-700">{tpl.subject}</p>
                <p className="line-clamp-2 text-[11px] text-slate-500">{tpl.body}</p>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Bulk Mail Modal */}
      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title={t('Send Bulk Mail Campaign')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const customList = bulkCustomEmails
              .split(/[,;\n]+/)
              .map((s) => s.trim().toLowerCase())
              .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
            const allEmails = Array.from(new Set([...bulkSelectedEmails, ...customList]));
            if (allEmails.length === 0) {
              toast(t('Select or enter at least one recipient email'), 'error');
              return;
            }
            setSendingBulk(true);
            try {
              const fd = new FormData();
              fd.append(
                'recipients',
                JSON.stringify(
                  allEmails.map((em) => {
                    const lead = leads.find((l) => l.email?.toLowerCase() === em);
                    const th = threads.find((t) => t.contact_email.toLowerCase() === em);
                    return {
                      email: em,
                      name: lead?.contact_person || lead?.company_name || th?.contact_name || undefined,
                    };
                  })
                )
              );
              fd.append('subject', bulkForm.subject.trim());
              fd.append('body', bulkForm.body.trim());
              if (bulkForm.tags.trim()) {
                fd.append(
                  'tags',
                  JSON.stringify(
                    bulkForm.tags
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                  )
                );
              }
              if (bulkDocIds.length > 0) fd.append('existingDocIds', JSON.stringify(bulkDocIds));
              bulkFiles.forEach((f) => fd.append('files', f));
              const res = await api.post('/crm/mail/bulk-send', fd);
              toast(
                t('Bulk mail sent to {sent} of {total} recipients', {
                  sent: String(res.data.sentCount),
                  total: String(res.data.total),
                }),
                'success'
              );
              setBulkOpen(false);
              setBulkSelectedEmails([]);
              setBulkCustomEmails('');
              setBulkForm({ subject: '', body: '', tags: 'Bulk Campaign' });
              setBulkFiles([]);
              setBulkDocIds([]);
              loadThreads();
            } catch (err) {
              toast(errorMessage(err, t('Bulk mail failed')), 'error');
            } finally {
              setSendingBulk(false);
            }
          }}
          className="space-y-3 text-xs"
        >
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-slate-900">
                {t('Select Recipients')} ({bulkSelectedEmails.length})
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const all = Array.from(
                      new Set([
                        ...leads.map((l) => l.email?.toLowerCase()).filter(Boolean),
                        ...threads.map((th) => th.contact_email.toLowerCase()),
                      ] as string[])
                    );
                    setBulkSelectedEmails(all);
                  }}
                  className="text-[11px] font-medium text-blue-600 hover:underline"
                >
                  {t('Select All')}
                </button>
                <button
                  type="button"
                  onClick={() => setBulkSelectedEmails([])}
                  className="text-[11px] text-slate-500 hover:underline"
                >
                  {t('Clear')}
                </button>
              </div>
            </div>
            <div className="max-h-32 space-y-1 overflow-y-auto">
              {Array.from(
                new Map(
                  [
                    ...leads
                      .filter((l) => l.email)
                      .map((l) => [l.email!.toLowerCase(), l.contact_person || l.company_name || l.email!] as const),
                    ...threads.map((th) => [th.contact_email.toLowerCase(), th.contact_name] as const),
                  ]
                ).entries()
              ).map(([email, name]) => {
                const checked = bulkSelectedEmails.includes(email);
                return (
                  <label key={email} className="flex items-center gap-2 text-slate-700">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setBulkSelectedEmails((prev) =>
                          checked ? prev.filter((x) => x !== email) : [...prev, email]
                        )
                      }
                    />
                    <span className="truncate font-medium">{name}</span>
                    <span className="truncate font-mono text-[11px] text-slate-500">({email})</span>
                  </label>
                );
              })}
            </div>
            <input
              value={bulkCustomEmails}
              onChange={(e) => setBulkCustomEmails(e.target.value)}
              placeholder={t('Or paste extra emails separated by commas...')}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <input
              required
              value={bulkForm.subject}
              onChange={(e) => setBulkForm({ ...bulkForm, subject: e.target.value })}
              placeholder={t('Subject')}
              className="flex-1 rounded-lg border border-slate-200 px-3 py-2"
            />
            <button
              type="button"
              onClick={() => {
                setTplTarget('bulk');
                setTemplatesOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileText className="h-3.5 w-3.5" /> {t('Use Template')}
            </button>
          </div>

          <textarea
            required
            rows={4}
            value={bulkForm.body}
            onChange={(e) => setBulkForm({ ...bulkForm, body: e.target.value })}
            placeholder={t('Message body... (Use {{name}} to personalize with recipient name)')}
            className="w-full rounded-lg border border-slate-200 px-3 py-2"
          />

          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">{t('Attach Multiple Files')}</label>
              <input
                type="file"
                multiple
                onChange={(e) => setBulkFiles(Array.from(e.target.files || []))}
                className="w-full text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">{t('Tags (comma separated)')}</label>
              <input
                value={bulkForm.tags}
                onChange={(e) => setBulkForm({ ...bulkForm, tags: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5"
              />
            </div>
          </div>

          {crmDocs.length > 0 && (
            <div>
              <p className="mb-1 font-medium text-slate-700">{t('Attach from CRM Documents')}</p>
              <div className="flex flex-wrap gap-1.5">
                {crmDocs.slice(0, 8).map((d) => {
                  const sel = bulkDocIds.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setBulkDocIds((prev) => (sel ? prev.filter((x) => x !== d.id) : [...prev, d.id]))
                      }
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                        sel ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {d.document_name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBulkOpen(false)} className="rounded-lg border border-slate-200 px-3 py-2">
              {t('Cancel')}
            </button>
            <button
              type="submit"
              disabled={sendingBulk}
              className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-50"
            >
              {sendingBulk ? t('Sending Bulk...') : t('Send Bulk Mail')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default CrmMailPage;
