import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from './AuthContext';

export interface ThemeConfig {
  presetId: string;
  designTemplate?: 'classic' | 'glass' | 'minimal' | 'editorial';
  primaryColor: string;
  bgColor: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
  sidebarTextColor: string;
  radius: 'sharp' | 'balanced' | 'rounded';
  density: 'compact' | 'comfortable' | 'spacious';
  fontFamily: 'inter' | 'jakarta' | 'dm-sans' | 'system';
  sidebarStyle: 'auto' | 'light' | 'dark';
}

export interface ThemePreset {
  id: string;
  name: string;
  tagline: string;
  isDark?: boolean;
  config: ThemeConfig;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'default',
    name: 'Default (Original)',
    tagline: 'Original NexusOps UI',
    config: {
      presetId: 'default',
      designTemplate: 'classic',
      primaryColor: '#0f172a',
      bgColor: '#f8fafc',
      surfaceColor: '#ffffff',
      textColor: '#0f172a',
      mutedTextColor: '#64748b',
      sidebarTextColor: '#334155',
      radius: 'balanced',
      density: 'comfortable',
      fontFamily: 'inter',
      sidebarStyle: 'light',
    },
  },
  {
    id: 'linear-slate',
    name: 'Linear Slate',
    tagline: 'Crisp minimalist SaaS',
    config: {
      presetId: 'linear-slate',
      primaryColor: '#0f172a',
      bgColor: '#f8fafc',
      surfaceColor: '#ffffff',
      textColor: '#0f172a',
      mutedTextColor: '#64748b',
      sidebarTextColor: '#334155',
      radius: 'balanced',
      density: 'comfortable',
      fontFamily: 'inter',
      sidebarStyle: 'light',
    },
  },
  {
    id: 'midnight-obsidian',
    name: 'Midnight Obsidian',
    tagline: 'Sleek dark studio',
    isDark: true,
    config: {
      presetId: 'midnight-obsidian',
      primaryColor: '#38bdf8',
      bgColor: '#0b1120',
      surfaceColor: '#111827',
      textColor: '#f8fafc',
      mutedTextColor: '#94a3b8',
      sidebarTextColor: '#e2e8f0',
      radius: 'balanced',
      density: 'comfortable',
      fontFamily: 'inter',
      sidebarStyle: 'dark',
    },
  },
  {
    id: 'emerald-executive',
    name: 'Emerald Executive',
    tagline: 'Fresh finance & ops',
    config: {
      presetId: 'emerald-executive',
      designTemplate: 'classic',
      primaryColor: '#059669',
      bgColor: '#dcfce7',
      surfaceColor: '#ffffff',
      textColor: '#064e3b',
      mutedTextColor: '#4b5563',
      sidebarTextColor: '#065f46',
      radius: 'rounded',
      density: 'comfortable',
      fontFamily: 'jakarta',
      sidebarStyle: 'light',
    },
  },
  {
    id: 'royal-indigo',
    name: 'Royal Indigo',
    tagline: 'Stripe-inspired clarity',
    config: {
      presetId: 'royal-indigo',
      designTemplate: 'classic',
      primaryColor: '#4f46e5',
      bgColor: '#e0e7ff',
      surfaceColor: '#ffffff',
      textColor: '#1e1b4b',
      mutedTextColor: '#64748b',
      sidebarTextColor: '#312e81',
      radius: 'balanced',
      density: 'comfortable',
      fontFamily: 'inter',
      sidebarStyle: 'light',
    },
  },
  {
    id: 'warm-sand',
    name: 'Warm Sand',
    tagline: 'Notion editorial warmth',
    config: {
      presetId: 'warm-sand',
      designTemplate: 'editorial',
      primaryColor: '#b45309',
      bgColor: '#fef3c7',
      surfaceColor: '#fffbeb',
      textColor: '#292524',
      mutedTextColor: '#78716c',
      sidebarTextColor: '#44403c',
      radius: 'sharp',
      density: 'comfortable',
      fontFamily: 'dm-sans',
      sidebarStyle: 'light',
    },
  },
  {
    id: 'crimson-studio',
    name: 'Crimson Studio',
    tagline: 'Bold coral & charcoal',
    config: {
      presetId: 'crimson-studio',
      designTemplate: 'classic',
      primaryColor: '#e11d48',
      bgColor: '#ffe4e6',
      surfaceColor: '#ffffff',
      textColor: '#1f2937',
      mutedTextColor: '#6b7280',
      sidebarTextColor: '#f8fafc',
      radius: 'rounded',
      density: 'comfortable',
      fontFamily: 'jakarta',
      sidebarStyle: 'dark',
    },
  },
];

const DEFAULT_THEME = THEME_PRESETS[0].config;

function isColorDark(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 < 140;
}

const RADIUS_MAP = {
  sharp: '4px',
  balanced: '10px',
  rounded: '16px',
};

const FONT_MAP = {
  inter: `'Inter', system-ui, -apple-system, sans-serif`,
  jakarta: `'Plus Jakarta Sans', 'Inter', system-ui, sans-serif`,
  'dm-sans': `'DM Sans', 'Inter', system-ui, sans-serif`,
  system: `system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`,
};

function applyThemeToDom(theme: ThemeConfig) {
  const root = document.documentElement;
  const isDefault = theme.presetId === 'default';
  const darkBg = isColorDark(theme.bgColor);
  const darkSurface = isColorDark(theme.surfaceColor);
  const darkPrimary = isColorDark(theme.primaryColor);
  const darkSidebarText = isColorDark(theme.sidebarTextColor);

  const sidebarBg =
    theme.sidebarStyle === 'dark'
      ? '#0b1120'
      : theme.sidebarStyle === 'light'
        ? darkSurface
          ? '#ffffff'
          : theme.surfaceColor
        : theme.surfaceColor;
  const sidebarBgIsDark = isColorDark(sidebarBg);
  // Guarantee readable contrast if a preset had light sidebarTextColor (e.g. Crimson Studio) and user switched to Light sidebar
  const safeSidebarText =
    sidebarBgIsDark === darkSidebarText
      ? sidebarBgIsDark
        ? '#f1f5f9'
        : '#1e293b'
      : theme.sidebarTextColor;

  root.style.setProperty('--theme-primary', theme.primaryColor);
  root.style.setProperty('--theme-primary-fg', darkPrimary ? '#ffffff' : '#0f172a');
  root.style.setProperty('--theme-bg', theme.bgColor);
  root.style.setProperty('--theme-surface', theme.surfaceColor);
  root.style.setProperty('--theme-text', theme.textColor);
  root.style.setProperty('--theme-text-muted', theme.mutedTextColor);
  root.style.setProperty('--theme-sidebar-bg', sidebarBg);
  root.style.setProperty('--theme-sidebar-text', safeSidebarText);
  root.style.setProperty('--theme-border', darkSurface ? 'rgba(255,255,255,0.14)' : '#e2e8f0');
  root.style.setProperty('--theme-radius', RADIUS_MAP[theme.radius]);
  root.style.setProperty('--theme-font', FONT_MAP[theme.fontFamily]);

  root.dataset.customTheme = isDefault ? 'false' : 'true';
  root.dataset.designTemplate = theme.designTemplate || 'classic';
  root.dataset.themeDark = darkBg ? 'true' : 'false';
  root.dataset.themeDensity = theme.density;
  root.dataset.sidebarStyle = theme.sidebarStyle;
}

interface ThemeContextValue {
  theme: ThemeConfig;
  setTheme: (next: ThemeConfig) => void;
  applyPreset: (presetId: string) => void;
  saveTenantTheme: (next?: ThemeConfig) => Promise<void>;
  saving: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { tenant } = useAuth();
  const storageKey = tenant ? `pts_theme_${tenant.tenantId}` : 'pts_theme_global';
  const [theme, setThemeState] = useState<ThemeConfig>(() => {
    try {
      const saved = localStorage.getItem('pts_theme_global');
      if (saved) return { ...DEFAULT_THEME, ...JSON.parse(saved) };
    } catch {
      // ignore
    }
    return DEFAULT_THEME;
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    applyThemeToDom(theme);
    try {
      localStorage.setItem(storageKey, JSON.stringify(theme));
      localStorage.setItem('pts_theme_global', JSON.stringify(theme));
    } catch {
      // ignore
    }
  }, [theme, storageKey]);

  useEffect(() => {
    if (!tenant) return;
    let active = true;
    try {
      const cached = localStorage.getItem(`pts_theme_${tenant.tenantId}`);
      if (cached) setThemeState({ ...DEFAULT_THEME, ...JSON.parse(cached) });
    } catch {
      // ignore
    }
    api
      .get('/business/theme')
      .then((r) => {
        if (active && r.data?.theme) {
          setThemeState({ ...DEFAULT_THEME, ...r.data.theme });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tenant?.tenantId]);

  const setTheme = (next: ThemeConfig) => {
    setThemeState(next);
  };

  const applyPreset = (presetId: string) => {
    const found = THEME_PRESETS.find((p) => p.id === presetId);
    if (found) setThemeState(found.config);
  };

  const saveTenantTheme = async (next?: ThemeConfig) => {
    const payload = next ?? theme;
    setSaving(true);
    try {
      if (tenant) {
        await api.put('/business/theme', payload);
      }
      setThemeState(payload);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, applyPreset, saveTenantTheme, saving }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
