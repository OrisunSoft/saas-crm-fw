import React, { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, ChevronDown, Copy, Menu, Palette, Power, Search, Share2, Shield, X } from 'lucide-react';
import { PwaInstallButton } from './PwaInstallButton';
import { useAuth } from '../context/AuthContext';
import { AiChatbotWidget } from './AiChatbotWidget';
import { ThemeStudioPanel } from './ThemeStudioPanel';
import { api } from '../lib/api';
import { formatInTimezone } from '../lib/format';
import { BrandLogo } from './BrandLogo';
import { Avatar } from './EmployeeCard';
import { DisplaySettings } from './DisplaySettings';
import { useNotifications } from '../lib/notifications';
import { NotificationItem } from './NotificationItem';
import { EmptyState, SkeletonRows } from './ui';
import { t, tCode } from '../lib/i18n';
import { ChatContext, useLiveChat } from '../lib/chat';
import { useLiveLocationTracker } from '../lib/liveLocation';
import { clientMenu, PLATFORM_MENU } from '../lib/menu';

export function AppShell() {
  const { user, tenant, workspaces, logout, switchTenant, hasPermission } = useAuth();
  useLiveLocationTracker(hasPermission('attendance.punch'));
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [myPhoto, setMyPhoto] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    const loadMyPhoto = () => {
      if (!tenant?.employeeId) {
        setMyPhoto(null);
        return;
      }
      api
        .get(`/employees/${tenant.employeeId}`)
        .then((res) => setMyPhoto(res.data?.employee?.profile_photo ?? null))
        .catch(() => {});
    };
    loadMyPhoto();
    window.addEventListener('nexus-profile-photo-updated', loadMyPhoto);
    return () => window.removeEventListener('nexus-profile-photo-updated', loadMyPhoto);
  }, [tenant?.employeeId, tenant?.tenantId]);
  const notifications = useNotifications(tenant?.tenantId);
  const chat = useLiveChat();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    employees: Array<{ id: number; full_name: string; employee_code: string }>;
    leads: Array<{ id: number; company_name: string; status: string }>;
    clients: Array<{ id: number; company_name: string; gst_number: string }>;
  } | null>(null);

  useEffect(() => {
    if (!tenant || searchQuery.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .get(`/core/search?q=${encodeURIComponent(searchQuery.trim())}`)
        .then((res) => setSearchResults(res.data))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, tenant]);

  useEffect(() => {
    document.title = tenant?.tenantName ?? 'NexusOps';
  }, [tenant?.tenantName]);

  const unreadCount = notifications.items.filter((n) => !n.read_at).length;

  // A Super Admin has no workspace, so only one of the two menus shows.
  const navGroups = tenant ? clientMenu(tenant) : user?.isPlatformAdmin ? PLATFORM_MENU : [];

  const isItemActive = (to: string) =>
    ['/', '/payroll', '/super-admin'].includes(to)
      ? pathname === to
      : pathname === to || pathname.startsWith(`${to}/`);

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const activeGroup = navGroups.find((g) => g.items.some((item) => isItemActive(item.to)));
    setOpenGroups((prev) => {
      if (Object.keys(prev).length === 0) {
        const init: Record<string, boolean> = {};
        if (activeGroup) init[activeGroup.title] = true;
        else if (navGroups[0]) init[navGroups[0].title] = true;
        return init;
      }
      if (activeGroup && !prev[activeGroup.title]) {
        return { ...prev, [activeGroup.title]: true };
      }
      return prev;
    });
  }, [pathname, tenant?.tenantId, user?.isPlatformAdmin]);

  const toggleGroup = (title: string) => {
    setOpenGroups((prev) => ({ ...prev, [title]: !prev[title] }));
  };

  const renderSidebarContent = () => (
    <div className="app-sidebar bg-white flex flex-col h-full border-r border-slate-200 w-64 max-w-[80vw] lg:max-w-[26vw]">
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200/80">
        <div className="flex min-w-0 items-center gap-2.5 font-semibold text-slate-900">
          {tenant?.logoUrl ? (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200/80 bg-white p-0.5 shadow-sm">
              <BrandLogo url={tenant.logoUrl} className="h-full w-full object-contain" />
            </div>
          ) : (
            <BrandLogo url={null} className="h-8 w-8 shrink-0" />
          )}
          <div className="min-w-0">
            <span className="sidebar-brand-title block truncate text-sm font-semibold leading-tight">
              {tenant?.tenantName ?? t('Founders Workplace')}
            </span>
            {tenant && (
              <span className="block truncate text-[10px] font-normal text-slate-400">
                {tenant.roleName}
              </span>
            )}
          </div>
        </div>
        <button
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1 rounded-md text-slate-500 hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto py-3 px-3 space-y-1.5">
        {navGroups.map((group) => {
          const isOpen = Boolean(openGroups[group.title]);
          const hasActive = group.items.some((item) => isItemActive(item.to));
          const hasChatUnread = group.items.some((item) => item.to === '/chat') && chat.unread > 0;
          return (
            <div
              key={group.title}
              className={`rounded-xl transition-colors duration-200 ${
                isOpen ? 'bg-slate-100/45 pb-1.5' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => toggleGroup(group.title)}
                aria-expanded={isOpen}
                className={`sidebar-nav-item w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[11px] font-semibold uppercase tracking-wider transition-all duration-200 ${
                  hasActive && !isOpen
                    ? 'bg-slate-200/80 text-slate-900 shadow-sm'
                    : isOpen
                      ? 'text-slate-900'
                      : 'text-slate-500 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <span
                    className={`h-1.5 w-1.5 rounded-full transition-all duration-300 ${
                      hasActive
                        ? 'bg-emerald-500 scale-125'
                        : isOpen
                          ? 'bg-slate-400'
                          : 'bg-slate-300'
                    }`}
                  />
                  <span className="truncate">{group.title}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {!isOpen && hasChatUnread && (
                    <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                      {Math.min(chat.unread, 99)}
                    </span>
                  )}
                  <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium leading-none text-slate-600">
                    {group.items.length}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-75 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                      isOpen ? 'rotate-180' : 'rotate-0'
                    }`}
                  />
                </span>
              </button>
              <div
                className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="mt-0.5 ml-3 pl-2.5 border-l border-slate-200/80 space-y-0.5 pr-1">
                    {group.items.map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={['/', '/payroll', '/super-admin'].includes(item.to)}
                        onClick={() => setSidebarOpen(false)}
                        className={({ isActive }) =>
                          `sidebar-nav-item flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-all duration-200 ${
                            isActive
                              ? 'is-active bg-slate-900 text-white shadow-sm translate-x-0.5'
                              : 'text-slate-600 hover:bg-white/80 hover:text-slate-900 hover:translate-x-0.5'
                          }`
                        }
                      >
                        <item.icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                        {item.to === '/chat' && chat.unread > 0 && (
                          <span className="ml-auto rounded-full bg-emerald-600 px-1.5 text-2xs font-semibold text-white">
                            {Math.min(chat.unread, 99)}
                          </span>
                        )}
                      </NavLink>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="p-3 border-t border-slate-200">
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <Avatar
            name={user?.fullName || 'U'}
            photo={myPhoto}
            className="w-8 h-8 text-xs border border-slate-200"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-900 truncate">{user?.fullName}</p>
            <p className="text-2xs text-slate-500 truncate">
              {tenant ? `${tenant.roleName} • ${tCode(tenant.dataScope)}` : t('Platform Admin')}
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            title={t('Sign out')}
            aria-label={t('Sign out')}
            className="group relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-rose-200/80 bg-rose-50/80 text-rose-600 shadow-sm transition-all duration-200 hover:border-rose-500 hover:bg-rose-600 hover:text-white hover:shadow-md hover:shadow-rose-500/25 active:scale-90"
          >
            <Power className="w-4 h-4 transition-transform duration-200 group-hover:scale-110" />
          </button>
        </div>
        {tenant && (() => {
          const inviteCode = tenant.tenantSlug || `PTS-${tenant.tenantId}`;
          const inviteUrl = `${window.location.origin}/login?invite=${encodeURIComponent(inviteCode)}`;
          const waText = `Join ${tenant.tenantName} on Founders Workplace!\nCompany Code: ${inviteCode}\nLogin & Sign up link: ${inviteUrl}`;
          return (
            <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50/90 p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <Share2 className="w-3 h-3" /> {t('Share Login & Code')}
                </span>
                <span className="font-mono text-[10px] font-bold text-slate-900 truncate max-w-[110px]">
                  {inviteCode}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(inviteCode).catch(() => {});
                    setCopiedInvite('code');
                    setTimeout(() => setCopiedInvite(null), 1500);
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Copy className="w-2.5 h-2.5" />
                  {copiedInvite === 'code' ? t('Copied') : t('Code')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(inviteUrl).catch(() => {});
                    setCopiedInvite('link');
                    setTimeout(() => setCopiedInvite(null), 1500);
                  }}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Copy className="w-2.5 h-2.5" />
                  {copiedInvite === 'link' ? t('Copied') : t('Link')}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center rounded-md bg-emerald-600 px-1.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-700"
                >
                  WhatsApp
                </a>
              </div>
            </div>
          );
        })()}
        <div className="mt-2">
          <PwaInstallButton compact />
        </div>
        {/* Product Maker Brand Badge */}
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-zinc-300/80 bg-gradient-to-r from-zinc-100/90 via-white to-zinc-100/90 px-2.5 py-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.05)]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-neutral-950 via-zinc-800 to-neutral-900 ring-1 ring-zinc-400/60 shadow-sm">
              <span className="bg-gradient-to-b from-white via-zinc-200 to-zinc-400 bg-clip-text text-[9px] font-black tracking-tighter text-transparent">
                FW
              </span>
            </span>
            <div className="min-w-0 leading-none">
              <p className="text-[8px] font-semibold uppercase tracking-[0.15em] text-zinc-500">
                Powered by
              </p>
              <p className="truncate text-[11px] font-bold tracking-tight text-neutral-950">
                Founders <span className="font-semibold text-zinc-500">Workplace</span>
              </p>
            </div>
          </div>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gradient-to-br from-zinc-300 to-zinc-500 ring-1 ring-zinc-400/40" />
        </div>
      </div>
    </div>
  );

  return (
    <div className="app-canvas min-h-screen flex bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen no-print">{renderSidebarContent()}</aside>

      {/* Mobile Sidebar */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setSidebarOpen(false)} />
          <div className="slide-from-left relative z-10">{renderSidebarContent()}</div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="glass h-14 border-b border-slate-200 px-4 flex items-center justify-between gap-3 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden shrink-0 p-1.5 rounded-md text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>

            {tenant?.logoUrl && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-0.5">
                <BrandLogo url={tenant.logoUrl} className="h-full w-full object-contain" />
              </div>
            )}

            {workspaces.length > 0 && (
              <div className="relative flex min-w-0 items-center">
                <select
                  value={tenant?.tenantId || ''}
                  onChange={async (e) => {
                    const tid = Number(e.target.value);
                    if (tid) {
                      await switchTenant(tid);
                      navigate('/');
                    }
                  }}
                  className="min-w-0 max-w-full truncate appearance-none bg-slate-50 border border-slate-200 rounded-lg pl-3 pr-8 py-1.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                >
                  {workspaces.map((w) => (
                    <option key={w.tenantId} value={w.tenantId}>
                      {w.businessName}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 pointer-events-none" />
              </div>
            )}
          </div>

          {/* Global Search */}
          {tenant && (
            <div className="relative hidden md:block w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('Search employees, leads, clients...')}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:bg-white focus:ring-2 focus:ring-slate-900"
              />
              {searchResults && (
                <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg p-2 z-50 max-h-80 overflow-y-auto">
                  {searchResults.employees.length === 0 &&
                  searchResults.leads.length === 0 &&
                  searchResults.clients.length === 0 ? (
                    <p className="text-xs text-slate-500 p-2">{t('No matches found')}</p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {searchResults.employees.map((e) => (
                        <button
                          key={`e-${e.id}`}
                          onClick={() => {
                            setSearchQuery('');
                            navigate(`/employees/${e.id}`);
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 flex justify-between"
                        >
                          <span className="font-medium">{e.full_name}</span>
                          <span className="text-slate-400">{e.employee_code}</span>
                        </button>
                      ))}
                      {searchResults.leads.map((l) => (
                        <button
                          key={`l-${l.id}`}
                          onClick={() => {
                            setSearchQuery('');
                            navigate('/crm/leads');
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 flex justify-between"
                        >
                          <span className="font-medium">{l.company_name}</span>
                          <span className="text-slate-400">{t('Lead')} • {tCode(l.status)}</span>
                        </button>
                      ))}
                      {searchResults.clients.map((c) => (
                        <button
                          key={`c-${c.id}`}
                          onClick={() => {
                            setSearchQuery('');
                            navigate('/crm/clients');
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-md hover:bg-slate-100 flex justify-between"
                        >
                          <span className="font-medium">{c.company_name}</span>
                          <span className="text-slate-400">{t('Client')}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Notifications */}
          <div className="relative flex items-center gap-2">
            {tenant && (
              <span className="hidden sm:inline-block text-2xs text-slate-400">
                {tenant.timezone}
              </span>
            )}
            <DisplaySettings />
            <button
              type="button"
              onClick={() => setThemeOpen(true)}
              aria-label="Theme Studio"
              title="Theme & Appearance Studio"
              className="p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Palette className="w-4 h-4" />
            </button>
            <button
              onClick={() => setNotifOpen(!notifOpen)}
              aria-label={t('Notifications')}
              aria-expanded={notifOpen}
              className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-2xs flex items-center justify-center font-semibold">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-11 w-80 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">{t('Notifications')}</span>
                  <button
                    onClick={notifications.markAllRead}
                    className="text-2xs text-slate-500 hover:text-slate-900"
                  >
                    {t('Mark all read')}
                  </button>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {notifications.items.length === 0 ? (
                    <p className="p-4 text-xs text-slate-500 text-center">{t('No notifications')}</p>
                  ) : (
                    notifications.items.slice(0, 8).map((item) => (
                      <NotificationItem
                        key={item.id}
                        item={item}
                        onRead={notifications.markRead}
                        onOpen={() => setNotifOpen(false)}
                      />
                    ))
                  )}
                </div>
                <Link
                  to="/core/notifications"
                  onClick={() => setNotifOpen(false)}
                  className="block border-t border-slate-200 p-2.5 text-center text-xs font-medium hover:bg-slate-50"
                >
                  {t('See all')}
                </Link>
              </div>
            )}
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 md:p-6 max-w-7xl w-full mx-auto">
          {tenant && ['SUSPENDED', 'CLOSED'].includes(tenant.tenantStatus) ? (
            <EmptyState
              icon={Shield}
              title={t('This workspace is {status}', {
                status: tCode(tenant.tenantStatus).toLowerCase(),
              })}
              description={t('Your data is safe. Please contact your provider to open it again.')}
            />
          ) : (
            // A new key plays the entrance, and reloads the data when the workspace changes.
            <div key={`${tenant?.tenantId}${pathname}`} className="rise">
              <Suspense fallback={<SkeletonRows />}>
                <ChatContext.Provider value={chat}>
                  <Outlet context={notifications} />
                </ChatContext.Provider>
              </Suspense>
            </div>
          )}
        </main>

        {/* Floating Right-Side Half-Circle Back Button */}
        {(pathname !== '/' || window.history.length > 1) && (
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
            title={t('Back')}
            aria-label={t('Back')}
            className="fixed right-0 top-1/2 -translate-y-1/2 z-50 group no-print focus:outline-none"
          >
            <div className="relative w-8 h-16 flex items-center justify-end translate-x-1.5 group-hover:translate-x-0 transition-transform duration-200">
              <svg
                viewBox="0 0 32 64"
                className="w-8 h-16 drop-shadow-sm"
                aria-hidden="true"
              >
                <path
                  d="M32 0 C14.3 0 0 14.3 0 32 C0 49.7 14.3 64 32 64 Z"
                  className="fill-slate-900 stroke-slate-900 group-hover:fill-black group-hover:stroke-black transition-colors duration-200"
                  strokeWidth="1.25"
                />
              </svg>
              <ArrowLeft className="w-3.5 h-3.5 text-white absolute right-2 transition-colors duration-200" />
            </div>
          </button>
        )}
        {/* Theme Studio Slide-Over Drawer */}
        {themeOpen && (
          <div className="fixed inset-0 z-[2000] flex justify-end no-print">
            <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]" onClick={() => setThemeOpen(false)} />
            <div className="relative z-10 flex h-full w-full max-w-md flex-col bg-white shadow-2xl border-l border-slate-200">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Theme &amp; Appearance Studio</h2>
                  <p className="text-[11px] text-slate-500">
                    Choose from 6 themes or customize 3 colors, text colors &amp; layout.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setThemeOpen(false)}
                  aria-label="Close Theme Studio"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-5">
                <ThemeStudioPanel compact />
              </div>
            </div>
          </div>
        )}

        {/* Floating 3D Orb AI Assistant */}
        <AiChatbotWidget />
      </div>
    </div>
  );
}
