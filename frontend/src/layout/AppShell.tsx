import { useEffect, useMemo } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { ComputerDesktopIcon, MagnifyingGlassIcon, MoonIcon, SunIcon } from '@heroicons/react/24/outline';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AppLauncher, CommandPalette, JumpSearch, NotificationBell, ShellFrame, ShellRouterProvider, UserMenu, jumpPages,
  type ShellLinkProps, type ShellSection,
} from '@worksuite/admin-shell';
import { useAuth } from '../lib/auth';
import { useTheme, type Theme } from '../lib/theme';
import { get, post } from '../lib/api';
import { ago } from '../lib/format';
import { cx } from '../components/ui';
import { NAV, findItem } from './nav';
import { CURRENT_APP, FALLBACK_APPS, fetchLauncherApps, isStaff } from './launcher';

/**
 * The signed-in frame: the shared WorkSuite admin layout (@worksuite/admin-shell). NAV (nav.ts) is the rail and
 * its section menus, filtered by the person's permissions; the bell, launcher, theme and account menu sit on the bar.
 */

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

/** WorkSuite Cloud 9-dot launcher: the staff apps, for AI Studio admins (feed with a built-in fallback). */
function Launcher({ closeKey }: { closeKey: string }) {
  const { data: apps = FALLBACK_APPS } = useQuery({ queryKey: ['wsc-launcher'], queryFn: () => fetchLauncherApps(), staleTime: 5 * 60_000 });
  return <AppLauncher apps={apps} selfId={CURRENT_APP} closeKey={closeKey} />;
}

const themes: { value: Theme; label: string; icon: typeof SunIcon }[] = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'System', icon: ComputerDesktopIcon },
];

/** Light / Dark / System (AI Studio keeps "System", so this stays a menu rather than the package's two-way button). */
function ThemeMenu() {
  const { theme, setTheme } = useTheme();
  const Current = themes.find((t) => t.value === theme)?.icon ?? ComputerDesktopIcon;
  return (
    <Menu as="div" className="relative">
      <MenuButton className="rounded-full p-2 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Theme">
        <Current aria-hidden className="size-5" />
      </MenuButton>
      <MenuItems transition anchor="bottom end" className="z-50 mt-2 w-36 rounded-md bg-white py-1 shadow-lg ring-1 ring-slate-900/5 transition data-closed:scale-95 data-closed:opacity-0 data-enter:duration-100 dark:bg-slate-800 dark:ring-white/10">
        {themes.map((t) => (
          <MenuItem key={t.value}>
            <button type="button" onClick={() => setTheme(t.value)} className={cx('flex w-full items-center gap-2 px-3 py-2 text-sm data-focus:bg-slate-50 dark:data-focus:bg-white/5', theme === t.value ? 'font-semibold text-brand-600 dark:text-blue-400' : 'text-slate-700 dark:text-slate-200')}>
              <t.icon aria-hidden className="size-4" /> {t.label}
            </button>
          </MenuItem>
        ))}
      </MenuItems>
    </Menu>
  );
}

/** Opens the ⌘K palette (phones, where the bar has no search field). */
const openPalette = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));

export function AppShell() {
  const { user, can, signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const item = findItem(pathname);
  const sections = useMemo(() => shellSections(can), [can]);
  const pages = useMemo(() => jumpPages(sections), [sections]);
  const active = Math.max(0, sections.findIndex((s) => s.title === item?.section));
  const router = useMemo(() => ({ Link: RouterLink, navigate: (href: string) => navigate(href) }), [navigate]);
  const role = String(user?.role_label ?? user?.role ?? '') || undefined;

  useEffect(() => {
    document.title = item ? `${item.label} · WorkSuite AI Studio` : 'WorkSuite AI Studio';
  }, [item]);

  // Customers use this frame as their console; everyone else sees the admin badge.
  const badge = user?.role === 'customer' ? 'Console' : 'Admin';
  return (
    <ShellRouterProvider router={router}>
      <ShellFrame
        home={{ href: '/', label: `WorkSuite AI Studio ${badge} home`, badge, tag: 'AI STUDIO', tagClass: 'bg-violet-500/15 text-violet-300 ring-violet-400/30', logo: '/brand/worksuite-wordmark-dark.png' }}
        sections={sections}
        active={active}
        isCurrent={(href) => item?.to === href}
        railLabel="AI Studio sections"
        collapseKey="aistudio.menuCollapsed"
        search={<JumpSearch pages={pages} id="aistudio-jump" />}
        breadcrumbs={item && item.to !== '/' ? [item.section, item.label] : undefined}
        actions={
          <>
            <button type="button" onClick={openPalette} aria-label="Search pages" className="rounded-full p-2 text-slate-300 hover:bg-white/10 hover:text-white md:hidden">
              <MagnifyingGlassIcon aria-hidden className="size-5" />
            </button>
            {isStaff(user?.role) && <Launcher closeKey={pathname} />}
            <Bell />
            <ThemeMenu />
            <UserMenu
              name={user?.name ?? ''}
              email={user?.email}
              role={role}
              closeKey={pathname}
              links={[
                { href: '/account', label: 'Account security', icon: 'lock' },
                ...(can('settings.view') ? [{ href: '/settings', label: 'Settings', icon: 'settings' }] : []),
              ]}
              onSignOut={() => { signOut(); navigate('/login'); }}
            />
          </>
        }
      >
        <div key={pathname} className="animate-fade-in">
          <Outlet />
        </div>
        <CommandPalette pages={pages} />
      </ShellFrame>
    </ShellRouterProvider>
  );
}
