import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  Globe,
  Layers,
  LogIn,
  Mail,
  MapPin,
  Menu,
  Monitor,
  Phone,
  Smartphone,
  TrendingUp,
  X,
} from 'lucide-react';
import { SITE_BRAND, SITE_PAGES, SitePageSpec } from '../../data/websitePages';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Smooth Instagram-reel style fade-in / fade-out container on scroll. */
function ReelSection({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setVisible(true);
      },
      { threshold: 0.08, rootMargin: '0px 0px -40px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div ref={ref} className={`fw-reel-item ${visible ? 'is-visible' : ''} ${className}`}>
      {children}
    </div>
  );
}

/** Interactive 3D perspective tilt card in Silver/Black/White. */
function Tilt3DCard({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.transform = `perspective(1000px) rotateX(${(-y * 9).toFixed(2)}deg) rotateY(${(x * 11).toFixed(2)}deg) translateZ(6px)`;
  };

  const handleLeave = () => {
    if (cardRef.current) {
      cardRef.current.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) translateZ(0px)';
    }
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={`transition-transform duration-300 ease-out will-change-transform ${className}`}
    >
      {children}
    </div>
  );
}

/** Interactive Draggable & Movable 3D Metallic Dice + Orbiting Telemetry Stack. */
const DICE_FACES = [
  {
    face: 1,
    transform: 'translateZ(84px)',
    label: 'GROWTH',
    metric: '+340%',
    sub: 'Team Velocity',
    pips: [4],
  },
  {
    face: 6,
    transform: 'rotateY(180deg) translateZ(84px)',
    label: 'ATTENDANCE',
    metric: '4-Pin',
    sub: 'Satellite Geofence',
    pips: [0, 2, 3, 5, 6, 8],
  },
  {
    face: 3,
    transform: 'rotateY(90deg) translateZ(84px)',
    label: 'CRM FUNNEL',
    metric: '7-Stage',
    sub: 'Website Lead API',
    pips: [0, 4, 8],
  },
  {
    face: 4,
    transform: 'rotateY(-90deg) translateZ(84px)',
    label: 'PAYROLL',
    metric: '1-Click',
    sub: 'Auto PDF Payslips',
    pips: [0, 2, 6, 8],
  },
  {
    face: 2,
    transform: 'rotateX(90deg) translateZ(84px)',
    label: 'AI ENGINE',
    metric: '4 Langs',
    sub: 'EN · HI · MR · GU',
    pips: [0, 8],
  },
  {
    face: 5,
    transform: 'rotateX(-90deg) translateZ(84px)',
    label: 'SECURITY',
    metric: 'RBAC',
    sub: 'Multi-Tenant Vault',
    pips: [0, 2, 4, 6, 8],
  },
] as const;

const FACE_TARGETS: Record<number, { rx: number; ry: number }> = {
  1: { rx: -12, ry: 18 },
  2: { rx: -90, ry: 12 },
  3: { rx: -10, ry: -90 },
  4: { rx: -10, ry: 90 },
  5: { rx: 90, ry: 12 },
  6: { rx: -12, ry: 180 },
};

function Hero3DGrowthPrism() {
  const [rot, setRot] = useState({ x: -18, y: 28 });
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [activeFace, setActiveFace] = useState<number>(1);
  const dragRef = useRef<{ x: number; y: number; rx: number; ry: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    if (dragging) return;
    const id = setInterval(() => {
      setRot((r) => ({ x: r.x, y: r.y + 0.45 }));
    }, 30);
    return () => clearInterval(id);
  }, [dragging]);

  const rollDice = () => {
    const next = Math.floor(Math.random() * 6) + 1;
    setActiveFace(next);
    const target = FACE_TARGETS[next];
    setRot({ x: target.rx + 360, y: target.ry + 360 });
    setOffset({ x: 0, y: 0 });
  };

  const activeInfo = DICE_FACES.find((f) => f.face === activeFace) ?? DICE_FACES[0];

  return (
    <div className="fw-3d-scene relative mx-auto flex h-[370px] w-full max-w-[440px] flex-col items-center justify-center select-none sm:h-[420px]">
      {/* 3D Isometric Floor Pattern */}
      <div
        className="pointer-events-none absolute inset-x-4 bottom-8 h-36 rounded-full opacity-50"
        style={{
          background: 'radial-gradient(circle, rgba(255,255,255,0.16) 0%, transparent 70%)',
          transform: 'perspective(600px) rotateX(68deg)',
        }}
      />
      <div className="fw-orbit-ring pointer-events-none absolute h-72 w-72 rounded-full border border-zinc-400/30 sm:h-80 sm:w-80" />
      <div
        className="fw-orbit-ring pointer-events-none absolute h-56 w-56 rounded-full border border-dashed border-white/20 sm:h-64 sm:w-64"
        style={{ animationDelay: '1.2s' }}
      />

      {/* Movable & Draggable 3D Metallic Die */}
      <div
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          setDragging(true);
          dragRef.current = { x: e.clientX, y: e.clientY, rx: rot.x, ry: rot.y, ox: offset.x, oy: offset.y };
        }}
        onPointerMove={(e) => {
          if (!dragging || !dragRef.current) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          setRot({ x: dragRef.current.rx - dy * 0.55, y: dragRef.current.ry + dx * 0.55 });
          setOffset({
            x: Math.max(-36, Math.min(36, dragRef.current.ox + dx * 0.18)),
            y: Math.max(-24, Math.min(24, dragRef.current.oy + dy * 0.18)),
          });
        }}
        onPointerUp={() => {
          setDragging(false);
          dragRef.current = null;
        }}
        style={{
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) rotateX(${rot.x}deg) rotateY(${rot.y}deg)`,
          transformStyle: 'preserve-3d',
          transition: dragging ? 'none' : 'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="relative h-40 w-40 cursor-grab active:cursor-grabbing touch-none sm:h-44 sm:w-44"
        title="Drag to spin & move 3D Die"
      >
        {DICE_FACES.map((face) => (
          <div
            key={face.face}
            style={{ transform: face.transform }}
            className="absolute inset-0 flex flex-col items-center justify-between rounded-2xl border border-zinc-300/45 bg-gradient-to-br from-zinc-900/95 via-neutral-950/95 to-zinc-800/95 p-3.5 text-center shadow-[0_0_32px_rgba(255,255,255,0.1)] backdrop-blur-md"
          >
            <div className="grid w-full grid-cols-3 gap-1 opacity-45">
              {Array.from({ length: 9 }).map((_, idx) => (
                <span key={idx} className="flex items-center justify-center h-2">
                  {(face.pips as readonly number[]).includes(idx) && (
                    <span className="h-1.5 w-1.5 rounded-full bg-gradient-to-b from-white to-zinc-400 shadow-[0_0_4px_rgba(255,255,255,0.8)]" />
                  )}
                </span>
              ))}
            </div>
            <div>
              <span className="block text-[9px] font-bold uppercase tracking-[0.2em] text-zinc-400">
                {face.label}
              </span>
              <span className="mt-0.5 block bg-gradient-to-b from-white via-zinc-200 to-zinc-400 bg-clip-text text-xl font-black tracking-tight text-transparent sm:text-2xl">
                {face.metric}
              </span>
              <span className="block text-[10px] font-medium text-zinc-300">{face.sub}</span>
            </div>
            <span className="font-mono text-[9px] text-zinc-500">DIE #{face.face}</span>
          </div>
        ))}
      </div>

      {/* Interactive Controls below 3D Die */}
      <div className="mt-7 flex flex-wrap items-center justify-center gap-2 z-10">
        <button
          type="button"
          onClick={rollDice}
          className="rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md transition hover:bg-white hover:text-neutral-950"
        >
          Roll 3D Die · {activeInfo.label}
        </button>
        <span className="rounded-full border border-white/10 bg-zinc-900/80 px-3 py-1.5 text-[10px] text-zinc-400">
          Drag die to rotate &amp; move
        </span>
      </div>
    </div>
  );
}

export function Website3D() {
  const { slug } = useParams<{ slug?: string }>();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [catOpen, setCatOpen] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaModal, setPwaModal] = useState(false);
  const [selectedModuleIdx, setSelectedModuleIdx] = useState(0);
  const [contactSent, setContactSent] = useState(false);
  const [contactBusy, setContactBusy] = useState(false);
  const [contactError, setContactError] = useState('');
  const [contactForm, setContactForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    companyName: '',
    requirement: '',
  });

  const activePage: SitePageSpec | null = slug
    ? SITE_PAGES.find((p) => p.slug === slug) ?? SITE_PAGES[0]
    : null;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setMenuOpen(false);
    setCatOpen(null);
  }, [slug]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const triggerPwaInstall = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      await installPrompt.userChoice;
      setInstallPrompt(null);
      return;
    }
    setPwaModal(true);
  };

  const categories: Array<SitePageSpec['category']> = ['Workforce', 'Attendance', 'CRM & Growth', 'Platform'];

  return (
    <div className="min-h-screen bg-[#050507] text-zinc-100 selection:bg-white selection:text-neutral-950">
      {/* Sticky Obsidian & Silver Header */}
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#050507]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-neutral-950 via-zinc-800 to-neutral-900 ring-1 ring-zinc-400/60 shadow-md">
              <span className="bg-gradient-to-b from-white via-zinc-200 to-zinc-400 bg-clip-text text-xs font-black tracking-tighter text-transparent">
                FW
              </span>
            </span>
            <div className="leading-tight">
              <span className="block text-sm font-bold tracking-tight text-white">
                Founders <span className="font-medium text-zinc-400">Workplace</span>
              </span>
              <span className="block text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                Powered by PTS
              </span>
            </div>
          </Link>

          {/* Desktop Mega-Menu */}
          <nav className="hidden items-center gap-1 lg:flex">
            <Link
              to="/"
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              Home
            </Link>
            {categories.map((cat) => {
              const items = SITE_PAGES.filter((p) => p.category === cat);
              const isOpen = catOpen === cat;
              return (
                <div
                  key={cat}
                  className="relative"
                  onMouseEnter={() => setCatOpen(cat)}
                  onMouseLeave={() => setCatOpen(null)}
                >
                  <button
                    type="button"
                    onClick={() => setCatOpen(isOpen ? null : cat)}
                    className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-white"
                  >
                    <span>{cat}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
                  </button>
                  {isOpen && (
                    <div className="absolute left-0 top-full w-64 pt-1.5">
                      <div className="rounded-2xl border border-white/15 bg-zinc-950/95 p-2 shadow-2xl backdrop-blur-xl">
                        {items.map((item) => (
                          <Link
                            key={item.slug}
                            to={`/site/${item.slug}`}
                            className="block rounded-xl px-3 py-2 text-xs transition-colors hover:bg-white/10"
                          >
                            <p className="font-semibold text-white">{item.navTitle}</p>
                            <p className="truncate text-[11px] text-zinc-400">{item.badge}</p>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <Link
              to="/site/features"
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              Architecture
            </Link>
            <Link
              to="/site/contact"
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              Contact
            </Link>
          </nav>

          {/* Actions: Install PWA + Sign In */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={triggerPwaInstall}
              className="hidden items-center gap-1.5 rounded-xl border border-zinc-600/80 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-zinc-400 hover:bg-zinc-800 sm:inline-flex"
            >
              <Download className="h-3.5 w-3.5" />
              <span>PWA App</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-b from-white to-zinc-300 px-3.5 py-1.5 text-xs font-bold text-neutral-950 shadow-sm transition-transform hover:scale-[1.02] active:scale-[0.98]"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Sign In</span>
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Toggle Menu"
              className="rounded-lg border border-white/15 p-1.5 text-zinc-300 lg:hidden"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {menuOpen && (
          <div className="max-h-[75vh] overflow-y-auto border-t border-white/10 bg-zinc-950 px-4 py-4 lg:hidden">
            <div className="mb-3 flex gap-2">
              <button
                type="button"
                onClick={triggerPwaInstall}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" /> Download PWA App
              </button>
              <Link
                to="/login"
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white py-2 text-xs font-bold text-neutral-950"
              >
                <LogIn className="h-3.5 w-3.5" /> Sign In
              </Link>
            </div>
            {categories.map((cat) => (
              <div key={cat} className="mb-3">
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-zinc-500">{cat}</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {SITE_PAGES.filter((p) => p.category === cat).map((p) => (
                    <Link
                      key={p.slug}
                      to={`/site/${p.slug}`}
                      className="rounded-lg border border-white/10 bg-zinc-900/70 px-2.5 py-2 text-xs text-zinc-200"
                    >
                      {p.navTitle}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </header>

      {/* Main Content: Either Dedicated Sub-Page (/site/:slug) OR 3D Home (/) */}
      {activePage ? (
        <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <ReelSection>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white"
              >
                ← Back to Founders Workplace
              </Link>
              <span className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                {activePage.category} · {activePage.badge}
              </span>
            </div>

            <div className="grid items-center gap-8 lg:grid-cols-2">
              <div>
                <h1 className="bg-gradient-to-b from-white via-zinc-100 to-zinc-400 bg-clip-text text-3xl font-extrabold tracking-tight text-transparent sm:text-5xl">
                  {activePage.title}
                </h1>
                <p className="mt-4 text-sm leading-relaxed text-zinc-300 sm:text-base">
                  {activePage.subtitle}
                </p>

                <div className="mt-6 grid grid-cols-3 gap-3">
                  {activePage.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-2xl border border-white/15 bg-zinc-900/80 p-3 text-center"
                    >
                      <p className="text-lg font-black text-white">{m.value}</p>
                      <p className="text-[11px] text-zinc-400">{m.label}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-7 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-bold text-neutral-950 shadow-lg hover:bg-zinc-200"
                  >
                    Launch Workspace <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={triggerPwaInstall}
                    className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-5 py-2.5 text-xs font-semibold text-white hover:border-zinc-500"
                  >
                    <Download className="h-4 w-4" /> Install PWA App
                  </button>
                </div>
              </div>

              <Tilt3DCard>
                <div className="overflow-hidden rounded-3xl border border-white/15 bg-zinc-900 shadow-[0_25px_70px_-15px_rgba(255,255,255,0.12)]">
                  <img
                    src={activePage.heroImage}
                    alt={activePage.title}
                    className="h-72 w-full object-cover grayscale contrast-125 sm:h-80"
                  />
                  <div className="border-t border-white/10 bg-zinc-950/90 p-4">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                      Workflow Architecture
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {activePage.workflow.map((step, i) => (
                        <div key={step} className="rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-2 text-[11px]">
                          <span className="font-mono text-zinc-500">0{i + 1}</span>
                          <p className="font-semibold text-zinc-100">{step}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </Tilt3DCard>
            </div>
          </ReelSection>

          {/* Feature Highlights */}
          <ReelSection className="mt-14">
            <div className="grid gap-4 md:grid-cols-3">
              {activePage.highlights.map((h) => (
                <Tilt3DCard key={h.title}>
                  <div className="h-full rounded-2xl border border-white/15 bg-gradient-to-b from-zinc-900 to-zinc-950 p-5">
                    <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-white text-neutral-950">
                      <Check className="h-4 w-4" />
                    </div>
                    <h3 className="text-sm font-bold text-white">{h.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{h.desc}</p>
                  </div>
                </Tilt3DCard>
              ))}
            </div>
          </ReelSection>

          {/* Interactive Contact Form on /site/contact */}
          {activePage.slug === 'contact' && (
            <ReelSection className="mt-12">
              <div className="grid gap-6 rounded-3xl border border-white/15 bg-zinc-950 p-6 md:grid-cols-2 md:p-8">
                <div>
                  <h2 className="text-xl font-bold text-white">Pawar Technology Services</h2>
                  <p className="mt-2 text-xs text-zinc-400">
                    Reach out for enterprise demos, custom biometric/API integrations, or dedicated multi-branch onboarding.
                  </p>
                  <div className="mt-6 space-y-3 text-xs text-zinc-200">
                    <p className="flex items-center gap-2.5">
                      <Mail className="h-4 w-4 text-zinc-400" /> {SITE_BRAND.email}
                    </p>
                    <p className="flex items-center gap-2.5">
                      <Phone className="h-4 w-4 text-zinc-400" /> {SITE_BRAND.phone}
                    </p>
                    <p className="flex items-start gap-2.5">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" /> {SITE_BRAND.address}
                    </p>
                  </div>
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setContactBusy(true);
                    setContactError('');
                    try {
                      await api.post('/crm/public/leads/pawar-technology-services', {
                        ...contactForm,
                        source: 'FOUNDERS_WORKPLACE_WEBSITE',
                        estimatedValue: 25000,
                        createDeal: true,
                      });
                      setContactSent(true);
                      setContactForm({ fullName: '', email: '', phone: '', companyName: '', requirement: '' });
                    } catch {
                      setContactError('Could not submit right now. Please try again.');
                    } finally {
                      setContactBusy(false);
                    }
                  }}
                  className="space-y-3 text-xs"
                >
                  <input
                    required
                    value={contactForm.fullName}
                    onChange={(e) => setContactForm({ ...contactForm, fullName: e.target.value })}
                    placeholder="Your Full Name"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-white placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      type="email"
                      required
                      value={contactForm.email}
                      onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                      placeholder="Work Email"
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-white placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
                    />
                    <input
                      type="tel"
                      value={contactForm.phone}
                      onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                      placeholder="Phone / WhatsApp"
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-white placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
                    />
                  </div>
                  <input
                    value={contactForm.companyName}
                    onChange={(e) => setContactForm({ ...contactForm, companyName: e.target.value })}
                    placeholder="Company / Organization Name"
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-white placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
                  />
                  <textarea
                    required
                    rows={3}
                    value={contactForm.requirement}
                    onChange={(e) => setContactForm({ ...contactForm, requirement: e.target.value })}
                    placeholder="Tell us about your team size & required modules..."
                    className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-white placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
                  />
                  {contactError && <p className="text-rose-400">{contactError}</p>}
                  <button
                    type="submit"
                    disabled={contactBusy}
                    className="w-full rounded-xl bg-white py-2.5 font-bold text-neutral-950 hover:bg-zinc-200 disabled:opacity-60"
                  >
                    {contactBusy
                      ? 'Sending to CRM Pipeline...'
                      : contactSent
                        ? 'Inquiry Added to Pawar Tech CRM Pipeline!'
                        : 'Request Callback'}
                  </button>
                </form>
              </div>
            </ReelSection>
          )}

          {/* Explore Other Pages */}
          <ReelSection className="mt-14">
            <h2 className="mb-4 text-sm font-bold uppercase tracking-widest text-zinc-400">
              Explore All 20+ Platform Modules
            </h2>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
              {SITE_PAGES.map((p) => (
                <Link
                  key={p.slug}
                  to={`/site/${p.slug}`}
                  className={`rounded-xl border px-3 py-2.5 text-xs transition-colors ${
                    p.slug === activePage.slug
                      ? 'border-white bg-white font-bold text-neutral-950'
                      : 'border-white/10 bg-zinc-900/70 text-zinc-300 hover:border-white/30 hover:text-white'
                  }`}
                >
                  {p.navTitle}
                </Link>
              ))}
            </div>
          </ReelSection>
        </main>
      ) : (
        <main>
          {/* HERO SECTION (3D Prism + Black/Silver/White) */}
          <section className="relative overflow-hidden border-b border-white/10 bg-[radial-gradient(ellipse_at_top,_rgba(255,255,255,0.12),_#050507_68%)] px-4 py-16 sm:px-6 lg:py-24">
            <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2">
              <ReelSection>
                <div className="inline-flex items-center gap-2 rounded-full border border-zinc-700 bg-zinc-900/80 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-widest text-zinc-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  <span>Powered by Pawar Technology Services</span>
                </div>
                <h1 className="mt-5 bg-gradient-to-b from-white via-zinc-100 to-zinc-500 bg-clip-text text-4xl font-black tracking-tight text-transparent sm:text-6xl">
                  Scale Your Business in 3D Precision.
                </h1>
                <p className="mt-5 max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-base">
                  <strong>Founders Workplace</strong> unites 4-Pin Satellite Geofencing, Live GPS Tracking, AI Face
                  Kiosk, Biometric ADMS, Payroll, CRM Pipeline, Gmail Sync, Team Chat, and Multilingual AI into one
                  obsidian-grade SaaS platform.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-b from-white to-zinc-300 px-6 py-3 text-xs font-bold text-neutral-950 shadow-[0_10px_30px_rgba(255,255,255,0.2)] transition-transform hover:scale-[1.02]"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>Sign In to Workspace</span>
                  </button>
                  <button
                    type="button"
                    onClick={triggerPwaInstall}
                    className="inline-flex items-center gap-2 rounded-xl border border-zinc-600 bg-zinc-900/90 px-5 py-3 text-xs font-semibold text-white hover:border-white/60"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download PWA App</span>
                  </button>
                  <Link
                    to="/site/features"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-zinc-300 hover:text-white"
                  >
                    Explore 20+ Modules <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="mt-10 grid grid-cols-3 gap-4 border-t border-white/10 pt-6">
                  {[
                    { k: '20+', v: 'Integrated Modules' },
                    { k: '4-Pin', v: 'Satellite Geofence' },
                    { k: '100%', v: 'Multi-Tenant RBAC' },
                  ].map((stat) => (
                    <div key={stat.v}>
                      <p className="text-2xl font-black text-white">{stat.k}</p>
                      <p className="text-[11px] text-zinc-400">{stat.v}</p>
                    </div>
                  ))}
                </div>
              </ReelSection>

              <ReelSection>
                <Hero3DGrowthPrism />
              </ReelSection>
            </div>
          </section>

          {/* LIGHT SILVER-WHITE CONTRAST SECTION: SCROLL-DRIVEN 3D ARCHITECTURAL STORYLINE (NO UNIFORM CARDS) */}
          <section className="relative overflow-x-hidden bg-gradient-to-b from-zinc-100 via-white to-zinc-100 px-4 py-16 text-neutral-950 sm:px-6 lg:py-24">
            <div className="fw-3d-grid-light pointer-events-none absolute inset-0" />
            <div className="relative mx-auto max-w-6xl">
              <ReelSection className="text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300 bg-white px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-zinc-600 shadow-sm">
                  <TrendingUp className="h-3 w-3" /> Scroll-Driven 3D Architecture
                </span>
                <h2 className="mt-3 text-3xl font-black tracking-tight text-neutral-950 sm:text-4xl">
                  Built for Founders Who Demand Speed &amp; Control
                </h2>
                <p className="mx-auto mt-3 max-w-2xl text-sm text-zinc-600">
                  As you scroll, each core pillar unfolds in 3D depth—connecting morning face-kiosk punches and field
                  GPS trails straight to CRM deals and automated payroll.
                </p>
              </ReelSection>

              <div className="mt-14 space-y-16 sm:space-y-24">
                {SITE_PAGES.slice(0, 6).map((page, idx) => {
                  const flipped = idx % 2 === 1;
                  return (
                    <ReelSection key={page.slug}>
                      <div className="grid items-center gap-8 lg:grid-cols-12">
                        {/* 3D Floating Monolith Stage */}
                        <div className={`lg:col-span-6 ${flipped ? 'lg:order-2' : ''}`}>
                          <Tilt3DCard>
                            <Link
                              to={`/site/${page.slug}`}
                              className="group relative block overflow-hidden rounded-3xl border border-zinc-300 bg-neutral-950 p-3 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.3)]"
                              style={{
                                transform: `perspective(1200px) rotateY(${flipped ? '-6deg' : '6deg'})`,
                              }}
                            >
                              <div className="relative h-56 overflow-hidden rounded-2xl sm:h-64">
                                <img
                                  src={page.heroImage}
                                  alt={page.navTitle}
                                  className="h-full w-full object-cover grayscale contrast-125 transition-transform duration-700 group-hover:scale-105"
                                />
                                <div className="absolute inset-0 bg-gradient-to-t from-neutral-950/90 via-neutral-950/20 to-transparent" />
                                <span className="absolute left-3 top-3 rounded-full border border-white/25 bg-neutral-950/80 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-md">
                                  {page.badge}
                                </span>
                                <span className="absolute bottom-3 right-4 font-mono text-3xl font-black text-white/30">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                              </div>
                            </Link>
                          </Tilt3DCard>
                        </div>

                        {/* Editorial Feature Narrative (Not a card!) */}
                        <div className={`space-y-4 px-1 ${flipped ? 'lg:order-1' : ''} lg:col-span-6`}>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-xs font-bold tracking-widest text-zinc-400">
                              PILLAR {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span className="h-px flex-1 bg-zinc-300" />
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                              {page.category}
                            </span>
                          </div>
                          <h3 className="text-2xl font-black tracking-tight text-neutral-950 sm:text-3xl break-words">
                            {page.navTitle}
                          </h3>
                          <p className="text-sm leading-relaxed text-zinc-600 break-words">{page.subtitle}</p>
                          <div className="flex flex-wrap gap-2 pt-1">
                            {page.highlights.slice(0, 3).map((h) => (
                              <span
                                key={h.title}
                                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-300 bg-white px-3 py-1 text-[11px] font-medium text-zinc-800 shadow-xs"
                              >
                                <Check className="h-3 w-3 text-neutral-950" />
                                <span>{h.title}</span>
                              </span>
                            ))}
                          </div>
                          <div className="pt-2">
                            <Link
                              to={`/site/${page.slug}`}
                              className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-neutral-950 hover:underline"
                            >
                              Explore {page.navTitle} <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        </div>
                      </div>
                    </ReelSection>
                  );
                })}
              </div>
            </div>
          </section>

          {/* DARK OBSIDIAN SECTION: INTERACTIVE 3D HOLOGRAPHIC MODULE DECK */}
          <section className="fw-3d-grid relative overflow-x-hidden border-y border-white/10 bg-[#07080b] px-4 py-16 sm:px-6 lg:py-24">
            <div className="mx-auto max-w-7xl">
              <ReelSection className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-400">
                    20+ Dedicated Capabilities
                  </p>
                  <h2 className="mt-1 text-2xl font-black text-white sm:text-4xl">
                    Interactive 3D Capability Matrix
                  </h2>
                </div>
                <Link
                  to="/site/features"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:border-white/50"
                >
                  View Full Suite <Layers className="h-3.5 w-3.5" />
                </Link>
              </ReelSection>

              <div className="mt-10 grid items-start gap-8 lg:grid-cols-12">
                {/* Architectural Index List */}
                <div className="grid gap-2 sm:grid-cols-2 lg:col-span-7">
                  {SITE_PAGES.filter((p) => p.slug !== 'pricing').map((p, idx) => {
                    const active = idx === selectedModuleIdx;
                    return (
                      <button
                        key={p.slug}
                        type="button"
                        onMouseEnter={() => setSelectedModuleIdx(idx)}
                        onClick={() => navigate(`/site/${p.slug}`)}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                          active
                            ? 'border-white bg-white text-neutral-950 shadow-lg'
                            : 'border-white/10 bg-zinc-950/80 text-zinc-300 hover:border-white/30 hover:text-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className={`font-mono text-[10px] ${active ? 'text-zinc-500' : 'text-zinc-500'}`}>
                            {String(idx + 1).padStart(2, '0')} · {p.category}
                          </span>
                          <p className="truncate text-xs font-bold">{p.navTitle}</p>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                      </button>
                    );
                  })}
                </div>

                {/* Live 3D Holographic Preview Stage */}
                {(() => {
                  const list = SITE_PAGES.filter((p) => p.slug !== 'pricing');
                  const current = list[selectedModuleIdx] ?? list[0];
                  return (
                    <div className="lg:col-span-5 lg:sticky lg:top-24">
                      <Tilt3DCard>
                        <div className="overflow-hidden rounded-3xl border border-white/20 bg-gradient-to-br from-zinc-900 via-neutral-950 to-zinc-900 p-5 shadow-[0_25px_70px_rgba(255,255,255,0.06)]">
                          <div className="relative h-48 overflow-hidden rounded-2xl border border-white/10">
                            <img
                              src={current.heroImage}
                              alt={current.navTitle}
                              className="h-full w-full object-cover grayscale contrast-125"
                            />
                            <span className="absolute left-3 top-3 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-neutral-950">
                              {current.badge}
                            </span>
                          </div>
                          <h3 className="mt-4 text-xl font-black text-white break-words">{current.navTitle}</h3>
                          <p className="mt-1.5 text-xs leading-relaxed text-zinc-400 break-words">{current.subtitle}</p>
                          <ul className="mt-4 space-y-1.5 text-xs text-zinc-300">
                            {current.highlights.slice(0, 3).map((h) => (
                              <li key={h.title} className="flex items-start gap-2">
                                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-white" />
                                <span className="break-words">{h.title}</span>
                              </li>
                            ))}
                          </ul>
                          <Link
                            to={`/site/${current.slug}`}
                            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-xs font-bold text-neutral-950 hover:bg-zinc-200"
                          >
                            Open {current.navTitle} <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </Tilt3DCard>
                    </div>
                  );
                })()}
              </div>
            </div>
          </section>

          {/* 3D ENTERPRISE DEPLOYMENT & LIVE DEMO CTA (NO PRICING) */}
          <section className="bg-white px-4 py-16 text-neutral-950 sm:px-6 lg:py-24">
            <div className="mx-auto max-w-5xl">
              <ReelSection>
                <Tilt3DCard>
                  <div className="relative overflow-hidden rounded-3xl border border-zinc-200 bg-gradient-to-br from-neutral-950 via-zinc-900 to-neutral-950 p-8 text-center text-white shadow-2xl sm:p-12">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-zinc-200">
                      <span className="h-1.5 w-1.5 rounded-full bg-white" /> Tailored Enterprise Deployment
                    </span>
                    <h2 className="mt-4 text-2xl font-black tracking-tight sm:text-4xl">
                      Ready to Launch Your Custom Multi-Tenant Workspace?
                    </h2>
                    <p className="mx-auto mt-3 max-w-2xl text-xs leading-relaxed text-zinc-300 sm:text-sm">
                      Get dedicated onboarding for your branches, biometric devices, custom website lead webhooks, and
                      full HRMS + CRM automation—built around your team&apos;s exact workflow.
                    </p>
                    <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                      <Link
                        to="/site/contact"
                        className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-xs font-bold text-neutral-950 hover:bg-zinc-200"
                      >
                        Book Live Demo &amp; Consultation <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => navigate('/login')}
                        className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-6 py-3 text-xs font-semibold text-white hover:bg-white/20"
                      >
                        <LogIn className="h-4 w-4" /> Sign In to Workspace
                      </button>
                    </div>
                  </div>
                </Tilt3DCard>
              </ReelSection>
            </div>
          </section>
        </main>
      )}

      {/* FOOTER WITH POWERED BY PTS LOGO & PUNE OFFICE DETAILS */}
      <footer className="border-t border-white/10 bg-[#050507] px-4 py-12 text-zinc-400 sm:px-6">
        <div className="mx-auto grid max-w-7xl gap-8 md:grid-cols-4">
          <div className="md:col-span-2">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-neutral-950 via-zinc-800 to-neutral-900 ring-1 ring-zinc-400/60">
                <span className="bg-gradient-to-b from-white via-zinc-200 to-zinc-400 bg-clip-text text-xs font-black text-transparent">
                  FW
                </span>
              </span>
              <div>
                <p className="text-sm font-bold text-white">Founders Workplace</p>
                <p className="text-[11px] text-zinc-500">All-in-One Workforce, Attendance & CRM Suite</p>
              </div>
            </div>

            <div className="mt-5 inline-flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0d111a] px-4 py-2.5">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-zinc-400">Powered by</span>
              <img src="/pts-logo.png" alt="Pawar Technology Services" className="h-7 w-auto object-contain" />
            </div>

            <div className="mt-5 space-y-2 text-xs text-zinc-400">
              <p className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-zinc-500" /> {SITE_BRAND.email}
              </p>
              <p className="flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 text-zinc-500" /> {SITE_BRAND.phone}
              </p>
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" /> {SITE_BRAND.address}
              </p>
            </div>
          </div>

          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-white">Platform</p>
            <ul className="space-y-2 text-xs">
              <li><Link to="/site/features" className="hover:text-white">All Features</Link></li>
              <li><Link to="/site/attendance" className="hover:text-white">4-Pin Geofencing</Link></li>
              <li><Link to="/site/live-tracking" className="hover:text-white">Live GPS Tracking</Link></li>
              <li><Link to="/site/face-kiosk" className="hover:text-white">Face Kiosk AI</Link></li>
              <li><Link to="/site/payroll" className="hover:text-white">Payroll & Payslips</Link></li>
            </ul>
          </div>

          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-white">Access & App</p>
            <ul className="space-y-2 text-xs">
              <li><Link to="/login" className="hover:text-white">RBAC Sign In</Link></li>
              <li><Link to="/site/pwa-app" className="hover:text-white">Download PWA App</Link></li>
              <li><Link to="/site/features" className="hover:text-white">Architecture</Link></li>
              <li><Link to="/site/about" className="hover:text-white">About PTS</Link></li>
              <li><Link to="/site/contact" className="hover:text-white">Contact Us</Link></li>
            </ul>
          </div>
        </div>
        <div className="mx-auto mt-10 flex max-w-7xl flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-6 text-[11px] text-zinc-500">
          <span>© {new Date().getFullYear()} Founders Workplace · Powered by Pawar Technology Services.</span>
          <span className="inline-flex items-center gap-1.5">
            <Globe className="h-3.5 w-3.5" /> Multi-Tenant Cloud Platform
          </span>
        </div>
      </footer>

      {/* PWA Install Modal for iOS / Desktop Fallback */}
      {pwaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-zinc-950 p-6 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Install Founders Workplace (PWA)</h3>
              <button type="button" onClick={() => setPwaModal(false)} className="rounded-lg p-1 text-zinc-400 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs text-zinc-300">
              <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-zinc-900 p-3">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-white" />
                <div>
                  <p className="font-semibold text-white">iPhone / iPad (Safari)</p>
                  <p className="mt-0.5 text-zinc-400">Tap the Share button (↑) and choose "Add to Home Screen".</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-zinc-900 p-3">
                <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-white" />
                <div>
                  <p className="font-semibold text-white">Android / Windows / Mac (Chrome or Edge)</p>
                  <p className="mt-0.5 text-zinc-400">Open browser menu (⋮) → "Install Founders Workplace" or click the install icon in the address bar.</p>
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPwaModal(false);
                  navigate('/login');
                }}
                className="rounded-xl bg-white px-4 py-2 text-xs font-bold text-neutral-950"
              >
                Go to Sign In
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
