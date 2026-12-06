import { describe, expect, it } from 'vitest';
import { activeNavId, searchPages, shellNavigation, toNotification } from './AppShell';
import { ALL_ITEMS, NAV } from './nav';

const links = (nav: ReturnType<typeof shellNavigation>) =>
  nav[0]!.items.flatMap((i) => (i.children ? i.children.filter((c) => !c.heading).map((c) => c.href) : [i.href]));

describe('WorkSuite UI navigation', () => {
  it('an admin sees every NAV page, in NAV order, one rail entry per section, Settings at the foot', () => {
    const nav = shellNavigation(() => true);
    const items = nav[0]!.items;
    expect(items.map((i) => i.label)).toEqual([...NAV.map((s) => s.short), 'Settings']);
    expect(items.at(-1)).toMatchObject({ id: 'settings', href: '/settings' });
    expect(links(nav)).toEqual([...ALL_ITEMS.filter((i) => i.to !== '/settings').map((i) => i.to), '/settings']);
  });
  it('drops pages without the permission, sections left empty, and Settings without settings.view', () => {
    const nav = shellNavigation((p) => p === 'portal.use' || p === 'chat.use');
    expect(nav[0]!.items.map((i) => i.label)).toEqual(['My work', 'AI']);
    expect(links(nav)).toEqual(['/portal', '/portal/datasets', '/portal/jobs', '/chat', '/speech']);
  });
  it('lights the page, and settings for /settings', () => {
    expect(activeNavId('/settings')).toBe('settings');
    expect(activeNavId('/portal/jobs')).toBe('/portal/jobs');
    expect(activeNavId('/engine/packages/7')).toBe('/engine/packages');
  });
  it('page search only offers permitted pages', () => {
    expect(searchPages((p) => p === 'chat.use', '').map((r) => r.url)).toEqual(['/chat', '/speech']);
    expect(searchPages(() => true, 'roles').map((r) => r.url)).toEqual(['/roles']);
  });
  it('maps AI Studio notifications for the bell', () => {
    expect(toNotification({ id: 4, title: 'Node down', level: 'error', created_at: '2026-12-06 10:00:00', read_at: null })).toMatchObject({ id: '4', appId: 'aistudio', level: 'error', read: false, title: 'Node down' });
  });
});
