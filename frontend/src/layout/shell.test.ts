import { describe, expect, it } from 'vitest';
import { isLink } from '@worksuite/admin-shell';
import { shellSections } from './AppShell';
import { ALL_ITEMS, NAV } from './nav';

describe('shared admin layout sections', () => {
  it('an admin sees every NAV page, in NAV order, one rail entry per section', () => {
    const s = shellSections(() => true);
    expect(s.map((x) => x.title)).toEqual(NAV.map((x) => x.heading));
    expect(s.flatMap((x) => x.rows.filter(isLink).map((r) => r.href))).toEqual(ALL_ITEMS.map((i) => i.to));
  });
  it('drops pages without the permission and sections left empty', () => {
    const s = shellSections((p) => p === 'portal.use' || p === 'chat.use');
    expect(s.map((x) => x.title)).toEqual(['My Workspace', 'AI Workspace']);
    expect(s[1]!.rows.map((r) => ('href' in r ? r.href : ''))).toEqual(['/chat', '/speech']);
  });
});
