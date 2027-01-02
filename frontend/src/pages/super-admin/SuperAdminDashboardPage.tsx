import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Server,
  Sliders,
  Sparkles,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import { ClientUsage } from '../../components/ClientUsage';
import { PlanModal } from '../../components/PlanModal';
import { StorageStack } from '../../components/StorageStack';
import { Badge, Card, PageHeader, PasswordInput } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { Client, getRenewals, isStopped, STATUS_COLORS, useClients } from '../../lib/clients';
import { formatBytes, formatInTimezone } from '../../lib/format';
import { t } from '../../lib/i18n';

const NVIDIA_MODELS = [
  'meta/llama-3.1-70b-instruct',
  'meta/llama-3.3-70b-instruct',
  'nvidia/llama-3.1-nemotron-70b-instruct',
  'mistralai/mixtral-8x22b-instruct-v0.1',
];

interface TelemetryData {
  timestamp: string;
  database: {
    questions: number;
    readQueries: number;
    writeQueries: number;
    threadsConnected: number;
    threadsRunning: number;
    uptimeSeconds: number;
    bytesReceived: number;
    bytesSent: number;
  };
  todayUsage: {
    tenant_id: number;
    reads: number;
    writes: number;
    last_used_at: string;
  }[];
  recentEvents: {
    id: number;
    tenant_id: number | null;
    business_name: string | null;
    module_code: string | null;
    action: string;
    entity_type: string | null;
    created_at: string;
  }[];
}

function formatUptime(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function SuperAdminDashboardPage() {
  const { clients, reload } = useClients();
  const { toast } = useToast();
  const sum = (value: (c: Client) => number) => clients.reduce((total, c) => total + value(c), 0);

  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [delta, setDelta] = useState<{ reads: number; writes: number }>({ reads: 0, writes: 0 });
  const [history, setHistory] = useState<{ reads: number; writes: number; at: string }[]>([]);
  const prevRef = useRef<{ reads: number; writes: number } | null>(null);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [busyTenantId, setBusyTenantId] = useState<number | null>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'storage' | 'analytics' | 'ai'>('overview');

  const [aiHasKey, setAiHasKey] = useState(false);
  const [aiMaskedKey, setAiMaskedKey] = useState('');
  const [aiSource, setAiSource] = useState<'database' | 'env' | 'none'>('none');
  const [aiModel, setAiModel] = useState(NVIDIA_MODELS[0]);
  const [nvidiaKeyInput, setNvidiaKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);

  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [oauthMaskedSecret, setOauthMaskedSecret] = useState('');
  const [oauthHasSecret, setOauthHasSecret] = useState(false);
  const [oauthRedirectUri, setOauthRedirectUri] = useState('http://localhost:5050/api/auth/google/callback');
  const [oauthSource, setOauthSource] = useState<'database' | 'env' | 'none'>('none');
  const [showOauthSecret, setShowOauthSecret] = useState(false);
  const [savingOauth, setSavingOauth] = useState(false);

  const [platformTokens, setPlatformTokens] = useState<{ name: string; maskedValue: string }[]>([]);
  const [tokenName, setTokenName] = useState('');
  const [tokenValue, setTokenValue] = useState('');
  const [savingToken, setSavingToken] = useState(false);

  const loadTelemetry = async () => {
    try {
      const r = await api.get('/super-admin/telemetry');
      const next = r.data as TelemetryData;
      if (prevRef.current) {
        const dr = Math.max(0, next.database.readQueries - prevRef.current.reads);
        const dw = Math.max(0, next.database.writeQueries - prevRef.current.writes);
        setDelta({ reads: dr, writes: dw });
        setHistory((h) => [
          ...h.slice(-19),
          {
            reads: dr,
            writes: dw,
            at: new Date().toLocaleTimeString([], { hour12: false, minute: '2-digit', second: '2-digit' }),
          },
        ]);
      }
      prevRef.current = {
        reads: next.database.readQueries,
        writes: next.database.writeQueries,
      };
      setTelemetry(next);
    } catch {
      // ignore transient poll errors
    }
  };

  useEffect(() => {
    loadTelemetry();
    const timer = setInterval(loadTelemetry, 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    api
      .get('/super-admin/ai-settings')
      .then((r) => {
        setAiHasKey(Boolean(r.data?.hasKey));
        setAiMaskedKey(String(r.data?.maskedKey || ''));
        if (r.data?.source) setAiSource(r.data.source);
        if (r.data?.model) setAiModel(String(r.data.model));
      })
      .catch(() => {});

    api
      .get('/super-admin/oauth-settings')
      .then((r) => {
        setOauthClientId(String(r.data?.clientId || ''));
        setOauthHasSecret(Boolean(r.data?.hasSecret));
        setOauthMaskedSecret(String(r.data?.maskedSecret || ''));
        if (r.data?.redirectUri) setOauthRedirectUri(String(r.data.redirectUri));
        if (r.data?.source) setOauthSource(r.data.source);
      })
      .catch(() => {});

    api
      .get('/super-admin/platform-tokens')
      .then((r) => setPlatformTokens(r.data || []))
      .catch(() => {});
  }, []);

  const saveOAuthSettings = async (clear = false) => {
    setSavingOauth(true);
    try {
      const r = await api.put('/super-admin/oauth-settings', {
        clear,
        clientId: clear ? undefined : oauthClientId.trim() || undefined,
        clientSecret: clear ? undefined : oauthClientSecret.trim() || undefined,
        redirectUri: clear ? undefined : oauthRedirectUri.trim() || undefined,
      });
      setOauthClientId(String(r.data?.clientId || ''));
      setOauthHasSecret(Boolean(r.data?.hasSecret));
      setOauthMaskedSecret(String(r.data?.maskedSecret || ''));
      setOauthRedirectUri(String(r.data?.redirectUri || 'http://localhost:5050/api/auth/google/callback'));
      setOauthSource(r.data?.source || 'none');
      setOauthClientSecret('');
      toast(clear ? t('OAuth override cleared') : t('Google OAuth settings saved'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Failed to save OAuth settings')), 'error');
    } finally {
      setSavingOauth(false);
    }
  };

  const savePlatformToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenName.trim() || !tokenValue.trim()) return;
    setSavingToken(true);
    try {
      const r = await api.put('/super-admin/platform-tokens', {
        name: tokenName.trim(),
        value: tokenValue.trim(),
      });
      setPlatformTokens(r.data || []);
      setTokenName('');
      setTokenValue('');
      toast(t('Platform token saved'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Failed to save token')), 'error');
    } finally {
      setSavingToken(false);
    }
  };

  const deletePlatformToken = async (name: string) => {
    try {
      const r = await api.delete(`/super-admin/platform-tokens/${encodeURIComponent(name)}`);
      setPlatformTokens(r.data || []);
      toast(t('Token removed'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Failed to remove token')), 'error');
    }
  };

  const expandStorage = async (client: Client, addGb: number) => {
    setBusyTenantId(client.id);
    try {
      await api.patch(`/super-admin/tenants/${client.id}/storage`, { addMb: addGb * 1024 });
      toast(t('Expanded +{gb} GB storage for {name}', { gb: addGb, name: client.business_name }), 'success');
      await Promise.all([reload(), loadTelemetry()]);
    } catch (err) {
      toast(errorMessage(err, t('Failed to expand storage')), 'error');
    } finally {
      setBusyTenantId(null);
    }
  };

  const toggleService = async (client: Client) => {
    const currentlyRunning = !isStopped(client);
    setBusyTenantId(client.id);
    try {
      await api.post(`/super-admin/tenants/${client.id}/service`, { running: !currentlyRunning });
      toast(
        currentlyRunning
          ? t('Service paused for {name}', { name: client.business_name })
          : t('Service started for {name}', { name: client.business_name }),
        'success'
      );
      await Promise.all([reload(), loadTelemetry()]);
    } catch (err) {
      toast(errorMessage(err, t('Could not update service state')), 'error');
    } finally {
      setBusyTenantId(null);
    }
  };

  const saveAiSettings = async (clearKey = false) => {
    setSavingAi(true);
    try {
      const r = await api.put('/super-admin/ai-settings', {
        nvidiaApiKey: clearKey ? undefined : nvidiaKeyInput.trim() || undefined,
        model: aiModel,
        clearKey,
      });
      setAiHasKey(Boolean(r.data?.hasKey));
      setAiMaskedKey(String(r.data?.maskedKey || ''));
      if (r.data?.source) setAiSource(r.data.source);
      setNvidiaKeyInput('');
      toast(clearKey ? 'NVIDIA API key removed' : 'NVIDIA AI settings saved', 'success');
    } catch (err) {
      toast(errorMessage(err, 'Failed to save NVIDIA AI settings'), 'error');
    } finally {
      setSavingAi(false);
    }
  };

  const testAiConnection = async () => {
    setTestingAi(true);
    try {
      const r = await api.post('/super-admin/ai-settings/test', {
        nvidiaApiKey: nvidiaKeyInput.trim() || undefined,
        model: aiModel,
      });
      toast(`NVIDIA AI connected (${r.data?.model}): ${r.data?.reply}`, 'success');
    } catch (err) {
      toast(errorMessage(err, 'NVIDIA AI connection test failed'), 'error');
    } finally {
      setTestingAi(false);
    }
  };

  const stats = [
    {
      to: 'clients',
      label: t('Live clients'),
      value: clients.filter((c) => !isStopped(c)).length,
      note: t('{n} in total', { n: clients.length }),
      icon: Server,
      accent: 'from-sky-500/20 to-indigo-500/10 border-sky-200',
    },
    {
      to: 'client-logs',
      label: t('Client logins'),
      value: sum((c) => c.total_logins),
      note: t('{n} active', { n: sum((c) => c.active_logins) }),
      icon: Users,
      accent: 'from-emerald-500/20 to-teal-500/10 border-emerald-200',
    },
    {
      to: 'storage',
      label: t('File storage'),
      value: formatBytes(sum((c) => c.file_bytes)),
      note: t('DB ~{size}', { size: formatBytes(sum((c) => c.database.bytes)) }),
      icon: HardDrive,
      accent: 'from-cyan-500/20 to-blue-500/10 border-cyan-200',
    },
    {
      to: 'renewals',
      label: t('Renewals due'),
      value: getRenewals(clients).filter((r) => r.isDue).length,
      note: t('Ended, or ending in 30 days'),
      icon: Layers,
      accent: 'from-amber-500/20 to-orange-500/10 border-amber-200',
    },
  ];

  const todayMap = new Map((telemetry?.todayUsage || []).map((u) => [u.tenant_id, u]));
  const totalTodayReads = (telemetry?.todayUsage || []).reduce((s, u) => s + u.reads, 0);
  const totalTodayWrites = (telemetry?.todayUsage || []).reduce((s, u) => s + u.writes, 0);
  const totalDbReads = telemetry?.database.readQueries ?? 0;
  const totalDbWrites = telemetry?.database.writeQueries ?? 0;
  const readPct = totalDbReads + totalDbWrites > 0 ? Math.round((totalDbReads / (totalDbReads + totalDbWrites)) * 100) : 75;
  const sortedClients = [...clients].sort((a, b) => {
    const ua = todayMap.get(a.id);
    const ub = todayMap.get(b.id);
    return (ub?.reads ?? 0) + (ub?.writes ?? 0) - ((ua?.reads ?? 0) + (ua?.writes ?? 0));
  });
  const maxHist = Math.max(1, ...history.map((h) => h.reads + h.writes));

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Super Admin')}
        subtitle={t('Platform health, client storage, live database telemetry, and AI configuration')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700">
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
              {telemetry ? `DB Up ${formatUptime(telemetry.database.uptimeSeconds)}` : t('Connecting...')}
            </span>
            <Link
              to="clients"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Server className="h-3.5 w-3.5" /> {t('Clients')}
            </Link>
            <Link
              to="logs"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Activity className="h-3.5 w-3.5" /> {t('Audit Logs')}
            </Link>
            <button
              type="button"
              onClick={() => {
                reload();
                loadTelemetry();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" /> {t('Refresh')}
            </button>
          </div>
        }
      />

      {/* Crisp KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.to} to={s.to}>
            <Card className="h-full p-4 transition-all hover:border-slate-300 hover:shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">{s.label}</p>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <s.icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{s.value}</p>
              <p className="mt-1 text-xs text-slate-500">{s.note}</p>
            </Card>
          </Link>
        ))}
      </div>

      {/* Clean Section Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2">
        {(
          [
            { id: 'overview', label: t('Live Telemetry'), icon: Database },
            { id: 'storage', label: t('Storage & Services'), icon: HardDrive },
            { id: 'analytics', label: t('Read/Write Graphs'), icon: Layers },
            { id: 'ai', label: t('AI & Keys'), icon: Bot },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <tab.icon className="h-3.5 w-3.5" />
              {tab.label}
              {tab.id === 'ai' && (
                <span
                  className={`ml-1 h-1.5 w-1.5 rounded-full ${aiHasKey ? 'bg-emerald-400' : 'bg-amber-400'}`}
                />
              )}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Live Infrastructure & Read/Write Telemetry Console */}
          <Card className="overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {t('Database & Read/Write Telemetry')}
              </h2>
              <p className="text-[11px] text-slate-500">
                {t('Live MariaDB query counters, per-tenant I/O, and audit write stream (5s interval)')}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              {telemetry ? `MariaDB Up ${formatUptime(telemetry.database.uptimeSeconds)}` : t('Connecting...')}
            </span>
            <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono text-slate-700">
              {telemetry?.database.threadsRunning ?? 0} active / {telemetry?.database.threadsConnected ?? 0} threads
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {/* Column 1: Tenant Workspaces by Today's Read/Write Activity */}
          <div className="p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                {t('Tenant I/O Today')} ({clients.length})
              </span>
              {selectedTenantId && (
                <button
                  type="button"
                  onClick={() => setSelectedTenantId(null)}
                  className="text-[11px] font-medium text-sky-600 hover:underline"
                >
                  {t('Clear filter')}
                </button>
              )}
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {sortedClients.map((c) => {
                const u = todayMap.get(c.id);
                const r = u?.reads ?? 0;
                const w = u?.writes ?? 0;
                const maxClientIo = Math.max(1, totalTodayReads + totalTodayWrites);
                const sharePct = Math.min(100, Math.round(((r + w) / maxClientIo) * 100));
                const active = !isStopped(c);
                const selected = selectedTenantId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedTenantId(selected ? null : c.id)}
                    className={`w-full rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                      selected
                        ? 'border-slate-900 bg-slate-100'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            active ? 'bg-emerald-500' : 'bg-rose-500'
                          }`}
                        />
                        <span className="truncate font-medium text-slate-900">{c.business_name}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-600 tabular-nums">
                        {r.toLocaleString('en-IN')}R · {w.toLocaleString('en-IN')}W
                      </span>
                    </div>
                    <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-slate-900 transition-all duration-500"
                        style={{ width: `${r + w > 0 ? Math.max(4, sharePct) : 0}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Column 2: Live 5s Throughput Pulse & Query Mix */}
          <div className="flex flex-col justify-between p-4">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">{t('Live Read / Write Pulse (5s)')}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  +{delta.reads}R / +{delta.writes}W
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <span className="text-[11px] text-slate-500">{t('Today Reads')}</span>
                  <p className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {totalTodayReads.toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <span className="text-[11px] text-slate-500">{t('Today Writes')}</span>
                  <p className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {totalTodayWrites.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>

              {/* Real 5s sample bar sparkline */}
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-500">
                  <span>{t('Recent 5s query deltas')}</span>
                  <span>
                    <span className="mr-2 inline-flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-900" /> Reads
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Writes
                    </span>
                  </span>
                </div>
                <div className="flex h-14 items-end gap-1">
                  {history.length === 0 ? (
                    <span className="my-auto w-full text-center text-[11px] text-slate-400">
                      {t('Sampling live query deltas...')}
                    </span>
                  ) : (
                    history.map((pt, i) => {
                      const rH = Math.round((pt.reads / maxHist) * 100);
                      const wH = Math.round((pt.writes / maxHist) * 100);
                      return (
                        <div
                          key={`${pt.at}-${i}`}
                          title={`${pt.at}: +${pt.reads} reads, +${pt.writes} writes`}
                          className="flex h-full flex-1 flex-col justify-end gap-[1px]"
                        >
                          {pt.writes > 0 && (
                            <div
                              className="w-full rounded-t-[2px] bg-amber-500"
                              style={{ height: `${Math.max(8, wH)}%` }}
                            />
                          )}
                          <div
                            className="w-full rounded-t-[2px] bg-slate-900"
                            style={{ height: `${pt.reads > 0 ? Math.max(8, rH) : 3}%` }}
                          />
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Read vs Write Engine Ratio */}
            <div className="mt-3">
              <div className="mb-1 flex justify-between text-[11px] text-slate-600">
                <span>SELECT {readPct}%</span>
                <span>INSERT / UPDATE / DELETE {100 - readPct}%</span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-amber-500">
                <div className="h-full bg-slate-900 transition-all duration-500" style={{ width: `${readPct}%` }} />
              </div>
            </div>
          </div>

          {/* Column 3: MariaDB Engine Counters & Recent Write Events */}
          <div className="p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">{t('MariaDB Engine Counters')}</span>
              <span className="font-mono text-[11px] text-slate-500">
                Q: {(telemetry?.database.questions ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                <span className="text-slate-500">Com_select</span>
                <p className="font-mono font-semibold text-slate-900 tabular-nums">
                  {totalDbReads.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                <span className="text-slate-500">Write Queries</span>
                <p className="font-mono font-semibold text-slate-900 tabular-nums">
                  {totalDbWrites.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                <span className="text-slate-500">Bytes Received</span>
                <p className="font-mono font-semibold text-slate-900 tabular-nums">
                  {telemetry ? formatBytes(telemetry.database.bytesReceived) : '—'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                <span className="text-slate-500">Bytes Sent</span>
                <p className="font-mono font-semibold text-slate-900 tabular-nums">
                  {telemetry ? formatBytes(telemetry.database.bytesSent) : '—'}
                </p>
              </div>
            </div>

            <div className="mt-3">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-700">{t('Recent Write Audit Events')}</span>
                <Link to="logs" className="font-medium text-sky-600 hover:underline">
                  {t('View all →')}
                </Link>
              </div>
              <div className="max-h-24 space-y-1 overflow-y-auto pr-1">
                {(telemetry?.recentEvents || [])
                  .filter((e) => !selectedTenantId || e.tenant_id === selectedTenantId)
                  .slice(0, 4)
                  .map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 rounded border border-slate-100 bg-slate-50/70 px-2 py-1 text-[11px]"
                    >
                      <span className="truncate text-slate-700">
                        <span className="font-medium text-slate-900">{ev.business_name || 'Platform'}</span>
                        {' · '}
                        <span className="font-mono text-[10px] text-slate-600">{ev.action}</span>
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {formatInTimezone(ev.created_at, undefined, { timeStyle: 'short' })}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      </Card>
        </div>
      )}

      {/* 3D Liquid Storage & Direct Client Admin Controls */}
      {activeTab === 'storage' && (
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {t('Client 3D Liquid Storage & Live Service Controls')}
            </h2>
            <p className="text-xs text-slate-500">
              {t('Liquid rises with storage usage. Expand client space in 1 click, pause/start services, or edit full plans.')}
            </p>
          </div>
          <Link to="clients" className="text-xs font-medium text-slate-700 hover:underline">
            {t('Manage all clients →')}
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {clients
            .filter((c) => !selectedTenantId || c.id === selectedTenantId)
            .map((c) => {
              const limitBytes = c.storage_limit_mb * 1024 ** 2;
              const pct = Math.min(100, Math.round((c.file_bytes / Math.max(1, limitBytes)) * 100));
              const stopped = isStopped(c);
              const u = todayMap.get(c.id);
              return (
                <Card key={c.id} className="flex gap-4 p-4 transition-shadow hover:shadow-sm">
                  <StorageStack used={c.file_bytes} limit={limitBytes} compact />
                  <div className="flex min-w-0 flex-1 flex-col text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold text-slate-900">{c.business_name}</h3>
                      <Badge variant={STATUS_COLORS[c.status]}>{c.status}</Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {formatBytes(c.file_bytes)} / {formatBytes(limitBytes)} ({pct}%) · DB{' '}
                      {formatBytes(c.database.bytes)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                      Logins: {c.active_logins}/{c.max_users} · Today R:{u?.reads ?? 0} W:{u?.writes ?? 0}
                    </p>

                    <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
                      {[1, 5, 10].map((gb) => (
                        <button
                          key={gb}
                          type="button"
                          disabled={busyTenantId === c.id}
                          onClick={() => expandStorage(c, gb)}
                          className="inline-flex items-center gap-0.5 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                        >
                          <Plus className="h-3 w-3" /> {gb} GB
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={busyTenantId === c.id}
                        onClick={() => toggleService(c)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                          stopped
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                        }`}
                      >
                        {stopped ? <PlayCircle className="h-3 w-3" /> : <PauseCircle className="h-3 w-3" />}
                        {stopped ? t('Start') : t('Pause')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingClient(c)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Sliders className="h-3 w-3" /> {t('Plan')}
                      </button>
                    </div>
                  </div>
                </Card>
              );
            })}
        </div>
      </div>
      )}

      {/* Real 14-day Read/Write Graphs */}
      {activeTab === 'analytics' && <ClientUsage clients={clients} />}

      {/* NVIDIA AI Platform Configuration */}
      {activeTab === 'ai' && (
      <>
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                NVIDIA AI Chatbot Key &amp; RAG Engine
              </h2>
              <p className="text-xs text-slate-500">
                Configure your NVIDIA NIM API key for the RBAC-scoped workspace AI assistant.
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
              aiHasKey
                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {aiHasKey ? `Key Active (${aiMaskedKey})` : 'Local RAG Fallback (No NVIDIA Key)'}
          </span>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              NVIDIA API Key (nvapi-...)
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type={showKey ? 'text' : 'password'}
                value={nvidiaKeyInput}
                onChange={(e) => setNvidiaKeyInput(e.target.value)}
                placeholder={aiHasKey ? `${aiMaskedKey} (${aiSource === 'env' ? '.env active' : 'DB saved'} — enter new to replace)` : 'nvapi-...'}
                className="h-9 w-full rounded-md border border-slate-200 bg-white pl-9 pr-10 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowKey((v) => !v);
                }}
                className="absolute right-2.5 top-1/2 z-10 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-700"
                title={showKey ? 'Hide key' : 'Show key'}
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {aiHasKey && (
              <p className="mt-1 text-[11px] text-emerald-700 font-mono">
                Configured ({aiSource === 'env' ? '.env' : 'Database'}): {aiMaskedKey}
              </p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              NVIDIA NIM Model
            </label>
            <select
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-slate-400 focus:outline-none"
            >
              {NVIDIA_MODELS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => saveAiSettings(false)}
            disabled={savingAi}
            className="inline-flex h-9 items-center rounded-md bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-black disabled:opacity-50"
          >
            {savingAi ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Save AI Settings
          </button>
          <button
            type="button"
            onClick={testAiConnection}
            disabled={testingAi}
            className="inline-flex h-9 items-center rounded-md border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {testingAi ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="mr-1.5 h-4 w-4" />
            )}
            Test NVIDIA Connection
          </button>
          {aiHasKey ? (
            <button
              type="button"
              onClick={() => saveAiSettings(true)}
              disabled={savingAi}
              className="inline-flex h-9 items-center rounded-md border border-rose-200 bg-white px-3.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              Remove Key
            </button>
          ) : null}
        </div>
      </Card>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Google OAuth 2.0 Credentials */}
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {t('Google OAuth 2.0 Credentials (Gmail CRM)')}
              </h2>
              <p className="text-xs text-slate-500">
                {t('Configure Client ID, Client Secret, and Redirect URI for 1-click Gmail OAuth login.')}
              </p>
            </div>
            <Badge variant={oauthSource === 'none' ? 'amber' : 'emerald'}>
              {oauthSource === 'database'
                ? t('DB Saved')
                : oauthSource === 'env'
                  ? t('.env Active')
                  : t('Not Set')}
            </Badge>
          </div>

          <div className="mt-4 space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-slate-700">GOOGLE_CLIENT_ID</label>
              <input
                type="text"
                value={oauthClientId}
                onChange={(e) => setOauthClientId(e.target.value)}
                placeholder="...apps.googleusercontent.com"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">GOOGLE_CLIENT_SECRET</label>
              <div className="relative">
                <input
                  type={showOauthSecret ? 'text' : 'password'}
                  value={oauthClientSecret}
                  onChange={(e) => setOauthClientSecret(e.target.value)}
                  placeholder={oauthHasSecret ? `Saved: ${oauthMaskedSecret} (enter new to replace)` : 'GOCSPX-...'}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white pl-3 pr-9 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setShowOauthSecret((v) => !v);
                  }}
                  className="absolute right-2.5 top-1/2 z-10 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-700"
                >
                  {showOauthSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">GOOGLE_REDIRECT_URI</label>
              <input
                type="text"
                value={oauthRedirectUri}
                onChange={(e) => setOauthRedirectUri(e.target.value)}
                placeholder="http://localhost:5050/api/auth/google/callback"
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={savingOauth}
              onClick={() => saveOAuthSettings(false)}
              className="inline-flex h-9 items-center rounded-md bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-black disabled:opacity-50"
            >
              {savingOauth && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              {t('Save OAuth Credentials')}
            </button>
            {oauthSource === 'database' && (
              <button
                type="button"
                disabled={savingOauth}
                onClick={() => saveOAuthSettings(true)}
                className="inline-flex h-9 items-center rounded-md border border-rose-200 bg-white px-3 text-xs font-medium text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="mr-1.5 h-3.5 w-3.5" /> {t('Clear Override')}
              </button>
            )}
          </div>
        </Card>

        {/* Other Platform Tokens & API Keys */}
        <Card className="p-5">
          <div className="border-b border-slate-100 pb-4">
            <h2 className="text-base font-semibold text-slate-900">
              {t('Other Platform Tokens & API Keys')}
            </h2>
            <p className="text-xs text-slate-500">
              {t('Store encrypted tokens for WhatsApp, SMS, Webhooks, or external integrations.')}
            </p>
          </div>

          <form onSubmit={savePlatformToken} className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
            <input
              required
              value={tokenName}
              onChange={(e) => setTokenName(e.target.value)}
              placeholder="TOKEN_NAME (e.g. WHATSAPP_TOKEN)"
              className="h-9 rounded-md border border-slate-200 bg-white px-3 font-mono text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
            />
            <PasswordInput
              required
              value={tokenValue}
              onChange={(e) => setTokenValue(e.target.value)}
              placeholder={t('Paste token or secret value')}
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingToken}
              className="inline-flex h-9 items-center justify-center rounded-md bg-slate-900 px-3 text-xs font-medium text-white hover:bg-black disabled:opacity-50"
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> {t('Add')}
            </button>
          </form>

          <div className="mt-4 space-y-2">
            {platformTokens.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                {t('No custom tokens saved yet.')}
              </p>
            ) : (
              platformTokens.map((tk) => (
                <div
                  key={tk.name}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-slate-900">{tk.name}</p>
                    <p className="font-mono text-[11px] text-slate-500">{tk.maskedValue}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deletePlatformToken(tk.name)}
                    className="rounded p-1 text-rose-600 hover:bg-rose-50"
                    title={t('Remove token')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
      </>
      )}

      <PlanModal client={editingClient} onClose={() => setEditingClient(null)} onSaved={reload} />
    </div>
  );
}
