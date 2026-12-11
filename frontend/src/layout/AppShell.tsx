import { useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AppLauncher, CommandPalette, JumpSearch, NotificationBell, ShellFrame, ShellRouterProvider, ThemeButton, UserProfileMenu, jumpPages, type ThemeAdapter,
  type ShellLinkProps, type ShellSection,
} from '@worksuite/admin-shell';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { get, post } from '../lib/api';
import { ago } from '../lib/format';
import { NAV, findItem } from './nav';
import { CURRENT_APP, FALLBACK_APPS, LAUNCHER_GROUPS, fetchLauncherApps } from './launcher';

/**
 * The signed-in frame: the shared WorkSuite admin layout (@worksuite/admin-shell 0.7.9, full width). NAV (nav.ts) is
 * the rail and its section menus, filtered by the person's permissions; the unified WorkSuite bar (ShellFrame `shell`)
 * carries "Go to a screen…", the launcher, bell and theme, and the account menu, always last.
 */

/** The unified WorkSuite bar's config (@worksuite/shell WorkSuiteShellConfig, through ShellFrame's `shell` prop). */
export type AiStudioShellConfig = NonNullable<ComponentProps<typeof ShellFrame>['shell']>;

/**
 * The bar (admin-shell 0.6 `shell`, WorkSuiteHeader variant "app"): the AI Studio lockup with the Console (customers)
 * or Admin badge. AI Studio keeps its own launcher (Cloud Admin me/apps through its API), bell and theme state
 * (`ws-theme`), so the bar's launcher feed and theme store are off and those controls come in through `actions`.
 */
export function aiStudioShell({ pathname, customer, search, searchCompact, actions, notifications, userMenu }: {
  pathname: string; customer: boolean; search: ReactNode; searchCompact: ReactNode; actions: ReactNode; notifications: ReactNode; userMenu: ReactNode;
}): AiStudioShellConfig {
  return {
    app: { id: CURRENT_APP, name: 'AI Studio', homeHref: '/' },
    variant: 'app',
    badge: customer ? 'console' : 'admin',
    currentPath: pathname,
    primaryAction: false,
    launcher: false,
    theme: false,
    search,
    searchCompact,
    actions,
    notifications,
    auth: { signedIn: true, dashboardHref: '/', userMenu },
  };
}

/** Rail icons from the package's set, one per NAV section (by heading). */
const SECTION_ICON: Record<string, string> = {
  Overview: 'dashboard',
  Infrastructure: 'server',
  'My Workspace': 'user',
  SinLama: 'rocket',
  'Sinhala Engine': 'activity',
  'AI Workspace': 'send',
  Gateway: 'key',
  Administration: 'settings',
};

/** The permission-filtered NAV as shell sections (a section with no page the person may open is left out). */
export function shellSections(can: (perm: string) => boolean): ShellSection[] {
  return NAV.flatMap((s) => {
    const rows = s.items.filter((i) => can(i.perm)).map((i) => ({ href: i.to, label: i.label }));
    return rows.length ? [{ label: s.short, title: s.heading, icon: SECTION_ICON[s.heading] ?? 'dashboard', rows }] : [];
  });
}

const RouterLink = ({ href, ...p }: ShellLinkProps) => <Link to={href} {...p} />;

interface Note { id: number; title?: string; message?: string; body?: string; type?: string; level?: string; read_at?: string | null; created_at?: string }

function Bell() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data } = useQuery({ queryKey: ['notifications', 'mine'], queryFn: () => get<{ rows: Note[]; unread: number }>('/notifications'), refetchInterval: 60_000 });
  const markAll = useMutation({ mutationFn: () => post('/notifications/read', {}), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const items = (data?.rows ?? []).slice(0, 12).map((n) => ({
    id: String(n.id),
    title: n.title ?? n.type ?? 'Notification',
    body: n.message ?? n.body ?? null,
    time: n.created_at ? ago(n.created_at) : undefined,
    read: !!n.read_at,
  }));
  return <NotificationBell onDark unread={data?.unread ?? 0} items={items} onOpen={() => navigate('/notifications')} onMarkAll={() => markAll.mutate()} viewAllHref="/notifications" />;
}

/** WorkSuite Cloud 9-dot launcher for everyone signed in: tiles from Cloud Admin me/apps (server-side), else only AI Studio. */
function Launcher({ closeKey }: { closeKey: string }) {
  const { data: apps = FALLBACK_APPS } = useQuery({ queryKey: ['wsc-launcher'], queryFn: () => fetchLauncherApps(), staleTime: 5 * 60_000 });
  return <AppLauncher apps={apps} selfId={CURRENT_APP} closeKey={closeKey} groups={LAUNCHER_GROUPS} />;
}

export function AppShell() {
  const { user, can, signOut } = useAuth();
  // One theme state for the bar's button and the profile menu's Appearance (light / dark / system).
  const { theme, setTheme } = useTheme();
  const themeAdapter = useMemo<ThemeAdapter>(() => ({
    read: () => (theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'),
    write: (t) => setTheme(t),
    pref: () => theme,
    setPref: (p) => setTheme(p),
  }), [theme, setTheme]);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const item = findItem(pathname);
  const sections = useMemo(() => shellSections(can), [can]);
  const pages = useMemo(() => jumpPages(sections), [sections]);
  const active = Math.max(0, sections.findIndex((s) => s.title === item?.section));
  const router = useMemo(() => ({ Link: RouterLink, navigate: (href: string) => navigate(href) }), [navigate]);
  const role = String(user?.role_label ?? user?.role ?? '') || undefined;
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    document.title = item ? `${item.label} · WorkSuite AI Studio` : 'WorkSuite AI Studio';
  }, [item]);

  // Customers use this frame as their console; everyone else sees the admin badge.
  const customer = user?.role === 'customer';
  const badge = customer ? 'Console' : 'Admin';
  /* The shared profile menu (admin-shell 0.1.9). Account & Security is AI Studio's own page. */
  const userMenu = (
    <UserProfileMenu
      name={user?.name ?? ''}
      email={user?.email}
      role={role}
      presence="online"
      closeKey={pathname}
      items={{
        security: { href: '/account' },
        settings: { href: '/settings', allowed: can('settings.view') },
        help: { href: 'https://developer.worksuitecloud.com/' },
      }}
      theme={themeAdapter}
      onSignOut={() => { signOut(); navigate('/login'); }}
    />
  );
  const shell = aiStudioShell({
    pathname,
    customer,
    search: <JumpSearch pages={pages} id="aistudio-jump" />,
    searchCompact: (
      <button type="button" onClick={() => setPalette(true)} aria-label="Search pages" className="rounded-full p-2 text-slate-300 hover:bg-white/10 hover:text-white md:hidden">
        <MagnifyingGlassIcon aria-hidden className="size-5" />
      </button>
    ),
    actions: (
      <>
        <Launcher closeKey={pathname} />
        <ThemeButton adapter={themeAdapter} />
      </>
    ),
    notifications: <Bell />,
    userMenu,
  });
  return (
    <ShellRouterProvider router={router}>
      <ShellFrame
        shell={shell}
        account={userMenu}
        home={{ href: '/', label: `WorkSuite AI Studio ${badge} home`, badge, tag: 'AI STUDIO', tagClass: 'bg-violet-500/15 text-violet-300 ring-violet-400/30', logo: '/brand/worksuite-wordmark-dark.png' }}
        sections={sections}
        active={active}
        isCurrent={(href) => item?.to === href}
        railLabel="AI Studio sections"
        collapseKey="aistudio.menuCollapsed"
        /* admin-shell 0.1.12 sidebar footer: Settings (platform configuration) at the foot of the rail for people with
           settings.view. No plan card: AI Studio has no plan or subscription API for customers. */
        settings={can('settings.view') ? { href: '/settings', label: 'Settings', current: pathname === '/settings' } : undefined}
        breadcrumbs={item && item.to !== '/' ? [item.section, item.label] : undefined}
      >
        <div key={pathname} className="animate-fade-in">
          <Outlet />
        </div>
        <CommandPalette pages={pages} open={palette} onOpenChange={setPalette} />
      </ShellFrame>
    </ShellRouterProvider>
  );
}
