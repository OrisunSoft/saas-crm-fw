export interface SitePageSpec {
  slug: string;
  category: 'Workforce' | 'Attendance' | 'CRM & Growth' | 'Platform';
  navTitle: string;
  badge: string;
  title: string;
  subtitle: string;
  heroImage: string;
  metrics: Array<{ label: string; value: string }>;
  highlights: Array<{ title: string; desc: string }>;
  workflow: string[];
}

export const SITE_BRAND = {
  productName: 'Founders Workplace',
  poweredBy: 'Pawar Technology Services',
  email: 'pawartechnologyservices@gmail.com',
  phone: '+91 909-664-9556',
  address:
    'Office No A1002 Boulevard Towers, Sadhu Vaswani Chowk, Camp, Pune, Maharashtra 411001, India',
};

export const SITE_PAGES: SitePageSpec[] = [
  {
    slug: 'features',
    category: 'Platform',
    navTitle: 'All Features',
    badge: 'Unified Suite',
    title: 'Every Operational Tool in One Silver-Grade Workspace',
    subtitle:
      'Replace fragmented attendance apps, spreadsheets, biometric tools, and CRMs with one cohesive multi-tenant operating system.',
    heroImage: 'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Core Modules', value: '4 Suites' },
      { label: 'Role Scopes', value: 'RBAC' },
      { label: 'Sync Speed', value: 'Real-Time' },
    ],
    highlights: [
      { title: 'Zero-Friction Onboarding', desc: 'Launch a new branch, shift, and team roster in under 5 minutes.' },
      { title: 'Unified RBAC Login', desc: 'One sign-in automatically routes Super Admin, Owners, Staff, and Kiosk terminals.' },
      { title: 'Cross-Device PWA', desc: 'Installable on Android, iOS, iPad, and Desktop with native camera and GPS.' },
    ],
    workflow: ['Create Workspace', 'Enable Modules', 'Assign RBAC Roles', 'Scale Across Branches'],
  },
  {
    slug: 'attendance',
    category: 'Attendance',
    navTitle: '4-Pin Geofencing',
    badge: 'Precision GPS',
    title: '4-Pin Square Office Geofencing',
    subtitle:
      'Draw exact 4-corner satellite boundaries around your office, plant, or site so check-ins only happen inside verified premises.',
    heroImage: 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Boundary Type', value: '4-Pin Polygon' },
      { label: 'GPS Accuracy', value: '±10m' },
      { label: 'Fence Modes', value: 'Strict / Flex' },
    ],
    highlights: [
      { title: 'Satellite Map Pinning', desc: 'Drop and drag 4 numbered corner pins or generate a 100m square in one click.' },
      { title: 'Location & Coordinate Search', desc: 'Search any city, area, or paste Google Maps coordinates directly.' },
      { title: 'Per-Employee Rules', desc: 'Control Geofence GPS, Face Kiosk, Biometric, and Web Punch per employee.' },
    ],
    workflow: ['Search Office Location', 'Place 4 Corner Pins', 'Enable Strict Mode', 'Auto-Verify Punches'],
  },
  {
    slug: 'live-tracking',
    category: 'Attendance',
    navTitle: 'Live GPS Tracking',
    badge: 'Field Intelligence',
    title: 'Live Satellite Map & Impossible Travel Detection',
    subtitle:
      'Track active field staff in real time with battery percentage, Wi-Fi/4G/5G signal status, route distance, and device-change alerts.',
    heroImage: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Auto-Start', value: 'Any Check-In' },
      { label: 'Telemetry', value: 'Battery + Net' },
      { label: 'Security', value: 'Travel Guard' },
    ],
    highlights: [
      { title: 'Auto-Start on Check-In', desc: 'GPS tracking starts automatically after GPS, Web, Face Kiosk, or Biometric check-in.' },
      { title: 'Impossible Travel Alerts', desc: 'Flags instant location jumps or logins from a different device mid-shift.' },
      { title: 'Responsive Multi-View', desc: 'Switch effortlessly between individual trails and full-team live satellite view.' },
    ],
    workflow: ['Employee Checks In', 'Telemetry Streams Live', 'Route & Distance Logged', 'Auto-Stops on Check-Out'],
  },
  {
    slug: 'face-kiosk',
    category: 'Attendance',
    navTitle: 'Face Kiosk AI',
    badge: 'On-Device Neural',
    title: 'Zero-Touch AI Face Recognition Kiosk',
    subtitle:
      'Turn any tablet or phone at your entrance into an instant face attendance terminal with auto-detect, liveness turn check, and entry popups.',
    heroImage: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Inference', value: 'ONNX Neural' },
      { label: 'Detection', value: 'Auto-Scan' },
      { label: 'Encryption', value: 'AES-256' },
    ],
    highlights: [
      { title: 'Instant Auto-Detect', desc: 'Walk up to the tablet—faces are matched automatically and return to ready state.' },
      { title: 'Encrypted Vector Storage', desc: 'Facial descriptors are encrypted at rest with your workspace key.' },
      { title: 'Dedicated Kiosk Login', desc: 'Locked-down terminal mode prevents staff from accessing admin settings.' },
    ],
    workflow: ['Enroll Face Profile', 'Open Kiosk Mode', 'Auto-Match & Punch', 'Sync to Live Map'],
  },
  {
    slug: 'biometric',
    category: 'Attendance',
    navTitle: 'Biometric ADMS',
    badge: 'Hardware Bridge',
    title: 'eSSL & ADMS Biometric Device Sync',
    subtitle:
      'Connect physical fingerprint and RFID wall devices directly to your cloud muster roll with per-device API keys and automatic deduplication.',
    heroImage: 'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Protocol', value: 'ADMS / Push' },
      { label: 'Deduplication', value: 'Automatic' },
      { label: 'Auth', value: 'Device Keys' },
    ],
    highlights: [
      { title: 'Multi-Branch Hardware', desc: 'Register devices per branch with IN, OUT, or BOTH direction policies.' },
      { title: 'Employee Code Mapping', desc: 'Map machine user IDs cleanly to employee profiles in one table.' },
      { title: 'Unified Muster Roll', desc: 'Biometric, Face Kiosk, and GPS punches merge into a single daily timesheet.' },
    ],
    workflow: ['Register Device', 'Generate Key', 'Map Staff IDs', 'Real-Time Punch Sync'],
  },
  {
    slug: 'employees',
    category: 'Workforce',
    navTitle: 'Employee Directory',
    badge: 'People Core',
    title: 'Complete Employee Lifecycle & Document Vault',
    subtitle:
      'Manage profiles, departments, designations, emergency contacts, status history, and encrypted ID documents in one structured directory.',
    heroImage: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'ID Vault', value: 'Encrypted' },
      { label: 'Org Tree', value: 'Multi-Branch' },
      { label: 'Credentials', value: '1-Click' },
    ],
    highlights: [
      { title: 'Tenant-Isolated Logins', desc: 'Create staff accounts cleanly without cross-company email conflicts.' },
      { title: 'Encrypted Aadhaar & PAN', desc: 'Sensitive government IDs are encrypted with audited access logs.' },
      { title: 'Bulk Mode Controls', desc: 'Enable or restrict GPS, Kiosk, Biometric, and Live Tracking per person.' },
    ],
    workflow: ['Add Employee', 'Assign Shift & Branch', 'Upload KYC Docs', 'Issue App Login'],
  },
  {
    slug: 'payroll',
    category: 'Workforce',
    navTitle: 'Payroll & Payslips',
    badge: 'Automated Runs',
    title: 'Attendance-Linked Payroll & Instant Payslips',
    subtitle:
      'Convert verified attendance days, late marks, half-days, salary advances, and extras into accurate monthly payroll runs and PDF payslips.',
    heroImage: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Deductions', value: 'Auto-Calc' },
      { label: 'Advances', value: 'Tracked' },
      { label: 'Export', value: 'Excel / PDF' },
    ],
    highlights: [
      { title: 'Zero Manual Spreadsheets', desc: 'Pulls present days, paid leaves, and half-days directly from attendance.' },
      { title: 'Advance Repayment Ledger', desc: 'Track employee salary advances and automatic monthly EMI deductions.' },
      { title: 'Self-Service Payslips', desc: 'Staff can view and download their monthly payslips from their own login.' },
    ],
    workflow: ['Set Salary Structure', 'Review Attendance', 'Close Payroll Run', 'Publish Payslips'],
  },
  {
    slug: 'leaves',
    category: 'Workforce',
    navTitle: 'Leaves & Holidays',
    badge: 'Time Off',
    title: 'Leave Balances, Approvals & Branch Holidays',
    subtitle:
      'Configure paid and unpaid leave quotas, approve team requests in one click, and maintain branch-specific holiday calendars.',
    heroImage: 'https://images.unsplash.com/photo-1506784983877-45594efa4cbe?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Quotas', value: 'Custom Types' },
      { label: 'Approvals', value: 'Instant' },
      { label: 'Calendar', value: 'Per Branch' },
    ],
    highlights: [
      { title: 'Automatic Balance Updates', desc: 'Approved leaves automatically deduct balances and mark attendance days.' },
      { title: 'Manager Scope Rules', desc: 'Managers approve only their assigned branch or department team.' },
      { title: 'Holiday Sync', desc: 'Branch holidays automatically exclude non-working days from absent counts.' },
    ],
    workflow: ['Define Leave Types', 'Staff Applies', 'Manager Approves', 'Payroll Syncs'],
  },
  {
    slug: 'crm-leads',
    category: 'CRM & Growth',
    navTitle: 'CRM Leads Funnel',
    badge: 'Pipeline',
    title: 'Visual 7-Stage Leads Pipeline & Capture',
    subtitle:
      'Capture incoming inquiries, assign sales reps with stage permissions, log calls and follow-ups, and convert qualified leads into clients.',
    heroImage: 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Stages', value: '7-Step Kanban' },
      { label: 'Ownership', value: 'Rep-Locked' },
      { label: 'Conversion', value: '1-Click Client' },
    ],
    highlights: [
      { title: 'Conflict-Free Lead Claiming', desc: 'Once claimed, leads lock to the owning rep with full activity history.' },
      { title: 'Stage-Level Access', desc: 'Control which pipeline stages each sales executive can view or edit.' },
      { title: 'Instant Conversion', desc: 'Turn won leads into full CRM client accounts without re-entering data.' },
    ],
    workflow: ['Capture Lead', 'Log Follow-Ups', 'Move Through Stages', 'Convert to Client'],
  },
  {
    slug: 'crm-deals',
    category: 'CRM & Growth',
    navTitle: 'Deals & Proposals',
    badge: 'Revenue',
    title: 'Deals, Itemized Proposals & Client Directory',
    subtitle:
      'Build branded multi-item proposals, track deal values across stages, and keep every client interaction organized.',
    heroImage: 'https://images.unsplash.com/photo-1556761175-5973dc0f32e7?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Proposals', value: 'Itemized' },
      { label: 'Deals', value: 'Value Tracked' },
      { label: 'Clients', value: '360° View' },
    ],
    highlights: [
      { title: 'Service Catalog', desc: 'Reuse standardized products and services across proposals and invoices.' },
      { title: 'Deal Forecasting', desc: 'See expected revenue by stage, owner, and closing month.' },
      { title: 'Client History', desc: 'View all deals, proposals, projects, and tickets under one client profile.' },
    ],
    workflow: ['Create Deal', 'Draft Proposal', 'Send to Client', 'Win & Kickoff'],
  },
  {
    slug: 'crm-projects',
    category: 'CRM & Growth',
    navTitle: 'Projects & Tickets',
    badge: 'Delivery',
    title: 'Client Projects, Task Boards & Support Desk',
    subtitle:
      'Deliver client engagements on schedule with milestone tasks, service checklists, meeting schedules, and support ticket tracking.',
    heroImage: 'https://images.unsplash.com/photo-1531403009284-440f080d1e12?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Tasks', value: 'Milestone' },
      { label: 'Tickets', value: 'SLA Ready' },
      { label: 'Calendar', value: 'Meetings' },
    ],
    highlights: [
      { title: 'Project Service Mapping', desc: 'Link sold services directly to project deliverables and team owners.' },
      { title: 'Client Support Tickets', desc: 'Track priority issues from open to resolution inside the same CRM.' },
      { title: 'Shared Calendar', desc: 'Coordinate demos, client reviews, and follow-up meetings cleanly.' },
    ],
    workflow: ['Launch Project', 'Assign Tasks', 'Track Support', 'Deliver on Time'],
  },
  {
    slug: 'crm-invoicing',
    category: 'CRM & Growth',
    navTitle: 'Invoices & Billing',
    badge: 'Finance',
    title: 'GST-Ready Invoices, Payments & Ledger',
    subtitle:
      'Generate professional itemized invoices from deals or proposals, record partial or full payments, and monitor overdue balances.',
    heroImage: 'https://images.unsplash.com/photo-1554224154-26032ffc0d07?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Billing', value: 'Itemized' },
      { label: 'Payments', value: 'Partial / Full' },
      { label: 'Documents', value: 'Vaulted' },
    ],
    highlights: [
      { title: 'Proposal to Invoice', desc: 'Convert approved proposals into ready-to-send invoices in one click.' },
      { title: 'Payment Tracking', desc: 'Log UPI, NEFT, card, or cash settlements against each invoice.' },
      { title: 'Revenue Insights', desc: 'Real-time totals for billed, collected, and outstanding receivables.' },
    ],
    workflow: ['Generate Invoice', 'Share with Client', 'Record Payment', 'Track Receivables'],
  },
  {
    slug: 'crm-mail',
    category: 'CRM & Growth',
    navTitle: 'CRM Mail & Gmail',
    badge: 'Inbox Sync',
    title: 'Built-In Gmail OAuth & Client Email Threads',
    subtitle:
      'Connect your business Gmail via OAuth 2.0, send proposals and invoices directly from CRM, and keep every thread linked to leads.',
    heroImage: 'https://images.unsplash.com/photo-1557200134-90327ee9fafa?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Auth', value: 'Google OAuth' },
      { label: 'Templates', value: 'Reusable' },
      { label: 'Attachments', value: 'CRM Docs' },
    ],
    highlights: [
      { title: 'Two-Way Gmail Sync', desc: 'Read, star, reply, and organize client email threads inside Founders Workplace.' },
      { title: 'Reusable Templates', desc: 'Standardize sales follow-ups, onboarding emails, and payment reminders.' },
      { title: 'Document Attachments', desc: 'Attach vaulted CRM proposals and documents without downloading.' },
    ],
    workflow: ['Connect Gmail', 'Pick Template', 'Attach Proposal', 'Track Thread'],
  },
  {
    slug: 'team-chat',
    category: 'Workforce',
    navTitle: 'Team Chat',
    badge: 'Real-Time',
    title: 'Instant Team Chat, @Mentions & Read Receipts',
    subtitle:
      'Keep your whole company or individual teammates connected over secure WebSockets with online presence, typing indicators, and @mentions.',
    heroImage: 'https://images.unsplash.com/photo-1521737604893-d14cc237f11d?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Transport', value: 'WebSocket' },
      { label: 'Channels', value: 'Team + DM' },
      { label: 'Status', value: 'Read Ticks' },
    ],
    highlights: [
      { title: 'Whole Team & Private DMs', desc: 'Broadcast announcements to everyone or message teammates privately.' },
      { title: 'Live Presence & Typing', desc: 'See who is online and typing in real time across web and PWA.' },
      { title: 'Unread Badges', desc: 'Never miss an @mention or urgent update from the floor or field.' },
    ],
    workflow: ['Open Team Chat', '@Mention Teammate', 'Real-Time Delivery', 'Instant Read Receipts'],
  },
  {
    slug: 'ai-assistant',
    category: 'Platform',
    navTitle: 'AI Assistant',
    badge: 'Multilingual',
    title: 'RBAC-Scoped Multilingual AI Business Assistant',
    subtitle:
      'Ask live questions about attendance, employees, leaves, and CRM revenue in English, Hindi, Marathi, or Gujarati—with voice playback.',
    heroImage: 'https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Languages', value: 'EN / HI / MR / GU' },
      { label: 'Scope', value: 'RBAC Strict' },
      { label: 'Charts', value: 'Live Visuals' },
    ],
    highlights: [
      { title: 'Natural Business Answers', desc: 'Get employee reports, today’s attendance, and CRM summaries in seconds.' },
      { title: 'Respects Every Permission', desc: 'Staff only see their own data; owners see full company analytics.' },
      { title: 'Voice & Mix Support', desc: 'Understands Hinglish, Marathi-English, and Gujarati-English queries.' },
    ],
    workflow: ['Open AI Assistant', 'Ask in Any Language', 'View Live Chart', 'Listen to Summary'],
  },
  {
    slug: 'security',
    category: 'Platform',
    navTitle: 'Security & RBAC',
    badge: 'Zero-Leakage',
    title: 'True Multi-Tenant SaaS Isolation & Audit Trails',
    subtitle:
      'Every workspace is strictly isolated by tenant ID with granular role permissions, impossible-travel checks, and immutable audit logs.',
    heroImage: 'https://images.unsplash.com/photo-1563986768609-322da13575f3?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Isolation', value: 'Tenant-Scoped' },
      { label: 'Tokens', value: 'JWT + Refresh' },
      { label: 'Auditing', value: 'Every Action' },
    ],
    highlights: [
      { title: 'Independent Tenant Users', desc: 'Each business manages its own staff and emails with zero cross-tenant leakage.' },
      { title: 'Custom Role Builder', desc: 'Grant exact module and data-scope permissions (ALL, BRANCH, DEPT, SELF).' },
      { title: 'Encrypted Secrets', desc: 'AES-256 encryption for KYC IDs, biometric vectors, and OAuth tokens.' },
    ],
    workflow: ['Isolate Tenant', 'Configure Roles', 'Enforce Scopes', 'Audit Every Change'],
  },
  {
    slug: 'pricing',
    category: 'Platform',
    navTitle: 'Enterprise Deployment',
    badge: 'Tailored Architecture',
    title: 'Modular Deployment Built Around Your Team',
    subtitle:
      'Enable the exact modules you need—HRMS Attendance & Payroll, Live GPS & Kiosk, or Full CRM—and scale logins, branches, and storage anytime.',
    heroImage: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Onboarding', value: 'Guided' },
      { label: 'Modules', value: 'Modular' },
      { label: 'Uptime', value: '99.9%' },
    ],
    highlights: [
      { title: 'Starter Workspace', desc: 'Up to 25 logins, Attendance + Geofencing, and 1 GB document storage.' },
      { title: 'Growth Suite', desc: 'Up to 150 logins, Payroll, Face Kiosk, Live GPS, and Full CRM.' },
      { title: 'Enterprise Custom', desc: '500+ logins, multi-branch ADMS biometric sync, Gmail OAuth, and 10+ GB vault.' },
    ],
    workflow: ['Pick Your Modules', 'Set Team Capacity', 'Launch in Minutes', 'Upgrade Anytime'],
  },
  {
    slug: 'pwa-app',
    category: 'Platform',
    navTitle: 'PWA App Download',
    badge: 'Any Device',
    title: 'Install Founders Workplace on Mobile, Tablet & PC',
    subtitle:
      'No app store delays. Install the lightweight Progressive Web App on Android, iPhone, iPad, Windows, or Mac directly from the browser.',
    heroImage: 'https://images.unsplash.com/photo-1512941937669-90a1b58e7e9c?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Platforms', value: 'iOS / Android / PC' },
      { label: 'Size', value: '< 2 MB' },
      { label: 'Updates', value: 'Instant' },
    ],
    highlights: [
      { title: 'Android & Desktop 1-Click', desc: 'Tap Download App on the login page to install natively via Chrome or Edge.' },
      { title: 'iPhone & iPad Safari', desc: 'Tap Share → Add to Home Screen for full-screen standalone app mode.' },
      { title: 'Live GPS & Camera Ready', desc: 'Supports background location heartbeats and Face Kiosk camera access.' },
    ],
    workflow: ['Open Login Page', 'Click Download App', 'Add to Home Screen', 'Sign In Once'],
  },
  {
    slug: 'about',
    category: 'Platform',
    navTitle: 'About PTS',
    badge: 'Our Story',
    title: 'Engineered by Pawar Technology Services',
    subtitle:
      'Headquartered in Pune, Pawar Technology Services builds high-reliability enterprise software that helps founders run teams and revenue without chaos.',
    heroImage: 'https://images.unsplash.com/photo-1497215728101-856f4ea42174?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Headquarters', value: 'Pune, India' },
      { label: 'Product', value: 'Founders Workplace' },
      { label: 'Focus', value: 'B2B SaaS' },
    ],
    highlights: [
      { title: 'Built for Indian & Global Teams', desc: 'Designed around real-world shift rules, biometric hardware, GST invoicing, and field GPS.' },
      { title: 'Obsidian-Grade Reliability', desc: 'Architected for speed, strict multi-tenant security, and mobile-first usability.' },
      { title: 'Dedicated Engineering Support', desc: 'Direct onboarding, custom module setup, and rapid feature delivery.' },
    ],
    workflow: ['Understand Operations', 'Architect Cleanly', 'Deploy Securely', 'Support Growth'],
  },
  {
    slug: 'contact',
    category: 'Platform',
    navTitle: 'Contact Us',
    badge: 'Get in Touch',
    title: 'Connect With Pawar Technology Services',
    subtitle:
      'Book a live walkthrough, request a custom tenant setup, or talk to our engineering team in Camp, Pune.',
    heroImage: 'https://images.unsplash.com/photo-1423666639041-f56000c27a9a?auto=format&fit=crop&w=1400&q=80',
    metrics: [
      { label: 'Phone', value: '+91 909-664-9556' },
      { label: 'City', value: 'Pune, MH' },
      { label: 'Response', value: '< 2 Hours' },
    ],
    highlights: [
      { title: 'Email Support', desc: 'pawartechnologyservices@gmail.com' },
      { title: 'Direct Phone', desc: '+91 909-664-9556' },
      { title: 'Office Address', desc: 'Office No A1002 Boulevard Towers, Sadhu Vaswani Chowk, Camp, Pune, Maharashtra 411001, India' },
    ],
    workflow: ['Send Inquiry', 'Schedule Demo', 'Configure Tenant', 'Go Live'],
  },
];
