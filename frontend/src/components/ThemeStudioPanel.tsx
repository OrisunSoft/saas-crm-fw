import { Check, Loader2, Palette, RotateCcw, Save } from 'lucide-react';
import { THEME_PRESETS, ThemeConfig, useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { errorMessage } from '../lib/api';

export function ThemeStudioPanel({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme, applyPreset, saveTenantTheme, saving } = useTheme();
  const { tenant } = useAuth();
  const { toast } = useToast();
  const canPersist = Boolean(tenant && tenant.permissions.includes('settings.manage'));

  const updateField = <K extends keyof ThemeConfig>(key: K, value: ThemeConfig[K]) => {
    setTheme({
      ...theme,
      presetId: 'custom',
      [key]: value,
    });
  };

  const handleSave = async () => {
    try {
      await saveTenantTheme();
      toast('Workspace theme saved', 'success');
    } catch (err) {
      toast(errorMessage(err, 'Failed to save theme'), 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* 6 Curated Theme Presets */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            6 Signature Themes
          </p>
          <button
            type="button"
            onClick={() => applyPreset('default')}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900"
          >
            <RotateCcw className="h-3 w-3" />
            Default (Original)
          </button>
        </div>
        <div className={`grid gap-2.5 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
          {THEME_PRESETS.map((preset) => {
            const active = theme.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className={`group relative flex flex-col rounded-xl border p-2.5 text-left transition-all ${
                  active
                    ? 'border-slate-900 ring-2 ring-slate-900/15 bg-slate-50'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <span
                      className="h-4 w-4 rounded-full border border-black/10"
                      style={{ backgroundColor: preset.config.primaryColor }}
                    />
                    <span
                      className="h-4 w-4 rounded-full border border-black/10"
                      style={{ backgroundColor: preset.config.bgColor }}
                    />
                    <span
                      className="h-4 w-4 rounded-full border border-black/10"
                      style={{ backgroundColor: preset.config.surfaceColor }}
                    />
                  </div>
                  {active && (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-white">
                      <Check className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-900">{preset.name}</p>
                <p className="text-[10px] text-slate-500">{preset.tagline}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3 Theme Colors */}
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          3 Core Theme Colors
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          {[
            { key: 'primaryColor' as const, label: 'Primary Accent' },
            { key: 'bgColor' as const, label: 'Canvas Background' },
            { key: 'surfaceColor' as const, label: 'Card / Surface' },
          ].map((c) => (
            <label
              key={c.key}
              className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer hover:border-slate-300"
            >
              <span className="text-[11px] font-medium text-slate-700">{c.label}</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={theme[c.key]}
                  onChange={(e) => updateField(c.key, e.target.value)}
                  className="h-7 w-7 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="font-mono text-[10px] uppercase text-slate-500">
                  {theme[c.key]}
                </span>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* Text Colors */}
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Text Colors
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          {[
            { key: 'textColor' as const, label: 'Primary Text' },
            { key: 'mutedTextColor' as const, label: 'Muted Text' },
            { key: 'sidebarTextColor' as const, label: 'Sidebar Text' },
          ].map((c) => (
            <label
              key={c.key}
              className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 cursor-pointer hover:border-slate-300"
            >
              <span className="text-[11px] font-medium text-slate-700">{c.label}</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={theme[c.key]}
                  onChange={(e) => updateField(c.key, e.target.value)}
                  className="h-7 w-7 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                <span className="font-mono text-[10px] uppercase text-slate-500">
                  {theme[c.key]}
                </span>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* Full UI Customization: Corners, Density, Font, Sidebar Style */}
      <div className={`grid gap-3 ${compact ? 'grid-cols-1' : 'sm:grid-cols-2'}`}>
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Design Template
          </label>
          <select
            value={theme.designTemplate || 'classic'}
            onChange={(e) =>
              updateField('designTemplate', e.target.value as ThemeConfig['designTemplate'])
            }
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
          >
            <option value="classic">Executive Classic</option>
            <option value="glass">Modern Glass</option>
            <option value="minimal">Minimalist Flat</option>
            <option value="editorial">Editorial Card</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Corner Radius
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {(['sharp', 'balanced', 'rounded'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => updateField('radius', r)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium capitalize ${
                  theme.radius === r
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Layout Density
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {(['compact', 'comfortable', 'spacious'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => updateField('density', d)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium capitalize ${
                  theme.density === d
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Typography
          </label>
          <select
            value={theme.fontFamily}
            onChange={(e) => updateField('fontFamily', e.target.value as ThemeConfig['fontFamily'])}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
          >
            <option value="inter">Inter (Modern SaaS)</option>
            <option value="jakarta">Plus Jakarta Sans</option>
            <option value="dm-sans">DM Sans</option>
            <option value="system">System UI</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Sidebar Style
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {(['auto', 'light', 'dark'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  const nextText =
                    s === 'light'
                      ? '#1e293b'
                      : s === 'dark'
                        ? '#f8fafc'
                        : theme.sidebarTextColor;
                  setTheme({
                    ...theme,
                    presetId: theme.presetId === 'default' ? 'custom' : theme.presetId,
                    sidebarStyle: s,
                    sidebarTextColor: nextText,
                  });
                }}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium capitalize ${
                  theme.sidebarStyle === s
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Save / Persistence Bar */}
      <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-3">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
          <Palette className="h-3.5 w-3.5" />
          {canPersist ? 'Applies live & saves for your whole workspace' : 'Applies live in your browser'}
        </span>
        {canPersist ? (
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-black disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Workspace Theme
          </button>
        ) : null}
      </div>
    </div>
  );
}
