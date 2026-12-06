import { useEffect, useMemo } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AppShell as WorkSuiteShell,
  Breadcrumbs,
  Icons,
  WorkSuiteApp,
  createSessionClient,
  sessionFromUser,
  type LinkComponent,
  type NavItem,
  type NavSection,
  type NotificationsClient,
  type SearchResult,
  type WorkSuiteClient,
  type WorkSuiteNotification,
} from '@worksuite/react';
import { useAuth, type User } from '../lib/auth';
import { get, post } from '../lib/api';
import { ALL_ITEMS, NAV, findItem } from './nav';
import { CURRENT_APP, anonymousFetch, isStaff, registryFor, selfApp } from './launcher';

/**
 * The signed-in frame: WorkSuite UI 0.3.0 `AppShell` (@worksuite/react). NAV (nav.ts) is the rail and its section
 * menus, filtered by the person's permissions. Staff see the Admin badge and no billing card; customers (My Workspace)
 * see the Console badge and no billing card either, because AI Studio has no plan or subscription API. The launcher
 * shows the staff feed (staff) or, when no registry can be read, only AI Studio itself.
 */

export const SETTINGS_HREF = '/settings';
/** People without settings.view: the rail's Settings opens their own Account & Security page. */
export const ACCOUNT_HREF = '/account';

/** Rail icons (Lucide, from the kit), one per NAV section (by heading). */
const SECTION_ICON: Record<string, NavItem['icon']> = {
  Overview: Icons.LayoutDashboard,
  Infrastructure: Icons.Server,
  'My Workspace': Icons.UserRound,
  SinLama: Icons.Sparkles,
  'Sinhala Engine': Icons.Activity,
  'AI Workspace': Icons.MessagesSquare,
  Gateway: Icons.KeyRound,
  Administration: Icons.ShieldCheck,
};

/**
 * The permission-filtered NAV as kit navigation: one rail entry per section, its pages as the section menu. Settings
 * leaves the Administration menu and becomes the `settings` item the kit pins to the foot of the rail, above Help.
 */
export function shellNavigation(can: (perm: string) => boolean): NavSection[] {
  const items: NavItem[] = NAV.flatMap((s) => {
    const rows = s.items.filter((i) => i.to !== SETTINGS_HREF && can(i.perm)).map((i) => ({ id: i.to, label: i.label, href: i.to }));
    if (!rows.length) return [];
    return [{ id: `section:${s.heading}`, label: s.short, icon: SECTION_ICON[s.heading] ?? Icons.LayoutDashboard, children: [{ id: `heading:${s.heading}`, label: s.heading, heading: true }, ...rows] }];
  });
  if (can('settings.view')) items.push({ id: 'settings', label: 'Settings', href: SETTINGS_HREF, icon: Icons.Settings });
  return [{ id: 'main', items }];
}

/** The navigation id the path lights. */
export function activeNavId(pathname: string): string | undefined {
  if (pathname === SETTINGS_HREF || pathname.startsWith(`${SETTINGS_HREF}/`)) return 'settings';
  return findItem(pathname)?.to;
}

/** "Go to a page": every page the person may open, matched by name or description. */
export function searchPages(can: (perm: string) => boolean, query: string): SearchResult[] {
  const q = query.trim().toLowerCase();
  return ALL_ITEMS.filter((i) => can(i.perm) && (!q || i.label.toLowerCase().includes(q) || i.description.toLowerCase().includes(q))).map((i) => ({
    id: `page:${i.to}`,
    type: 'page',
    group: 'Pages',
    title: i.label,
    subtitle: i.description,
    url: i.to,
  }));
}

interface Note { id: number; title?: string; message?: string; body?: string; type?: string; level?: string; read_at?: string | null; created_at?: string }

const LEVELS = new Set(['info', 'success', 'warning', 'error']);

/** AI Studio's own notifications (GET /api/notifications) for the kit's bell. */
export function toNotification(n: Note): WorkSuiteNotification {
  const level = String(n.level ?? n.type ?? 'info');
  return {
    id: String(n.id),
    appId: CURRENT_APP,
    title: n.title ?? n.type ?? 'Notification',
    body: n.message ?? n.body ?? undefined,
    level: (LEVELS.has(level) ? level : 'info') as WorkSuiteNotification['level'],
    createdAt: n.created_at ? new Date(n.created_at.replace(' ', 'T')).toISOString() : new Date(0).toISOString(),
    read: !!n.read_at,
    url: '/notifications',
  };
}

const notifications: NotificationsClient = {
  async list(opts) {
    const d = await get<{ rows: Note[] }>('/notifications').catch(() => ({ rows: [] as Note[] }));
    const rows = d.rows.map(toNotification);
    return (opts?.unreadOnly ? rows.filter((r) => !r.read) : rows).slice(0, opts?.limit ?? 20);
  },
  async markRead(ids) {
    await Promise.all(ids.map((id) => post('/notifications/read', { id: Number(id) }).catch(() => undefined)));
  },
  async markAllRead() {
    await post('/notifications/read', {}).catch(() => undefined);
  },
  onNotification: () => () => {},
};

/**
 * The kit's client over AI Studio's own session (lib/auth: its JWT stays in memory, the refresh token in an HttpOnly
 * cookie). Nothing token-related is handed to the kit.
 */
export function studioClient(user: User | null, signOut: () => void): WorkSuiteClient {
  return createSessionClient({
    appId: CURRENT_APP,
    getSession: () =>
      user
        ? { ...sessionFromUser({ id: String(user.id), name: user.name || user.email, email: user.email }), permissions: user.permissions ?? [], roles: [String(user.role_name ?? user.role ?? '')].filter(Boolean) }
        : null,
    signIn: () => window.location.assign('/login'),
    signOut: () => signOut(),
    registry: registryFor(user?.role),
    fetcher: anonymousFetch,
    notifications,
    links: { help: 'https://developer.worksuitecloud.com/' },
  });
}

const RouterLink: LinkComponent = ({ href, ...p }) => <Link to={href} {...p} />;

export function AppShell() {
  const { user, can, signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const item = findItem(pathname);
  const client = useMemo(() => studioClient(user, () => { signOut(); navigate('/login'); }), [user, signOut, navigate]);
  const navigation = useMemo(() => shellNavigation(can), [can]);
  const staff = isStaff(user?.role);

  useEffect(() => {
    document.title = item ? `${item.label} · WorkSuite AI Studio` : 'WorkSuite AI Studio';
  }, [item]);

  return (
    <WorkSuiteApp client={client} locales={['en']}>
      <WorkSuiteShell
        appName="AI Studio"
        productTag="AI STUDIO"
        badge={user?.role === 'customer' ? 'console' : 'admin'}
        homeHref="/"
        navigation={navigation}
        activeNavId={activeNavId(pathname)}
        linkComponent={RouterLink}
        navigate={(href) => navigate(href)}
        search={{ localSearch: (q) => searchPages(can, q) }}
        settingsHref={ACCOUNT_HREF}
        helpLinks={[{ id: 'developer', label: 'Developer docs', href: 'https://developer.worksuitecloud.com/' }]}
        userMenu={{ rows: { security: { href: ACCOUNT_HREF }, settings: { href: SETTINGS_HREF, allowed: can('settings.view') }, help: { href: 'https://developer.worksuitecloud.com/' } } }}
        launcher={{ fallbackApps: [selfApp()] }}
        hide={staff || user?.role === 'customer' ? ['organization'] : ['organization', 'launcher']}
        breadcrumbs={item && item.to !== '/' ? <Breadcrumbs items={[{ label: item.section }, { label: item.label }]} /> : undefined}
      >
        <div key={pathname} className="animate-fade-in">
          <Outlet />
        </div>
      </WorkSuiteShell>
    </WorkSuiteApp>
  );
}
