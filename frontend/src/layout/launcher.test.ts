import { describe, expect, it, vi } from 'vitest';
import { FALLBACK_APPS, fetchLauncherApps, isStaff } from './launcher';

const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });

describe('launcher feed (shared reader)', () => {
  it('keeps valid https apps and drops the rest, AI Studio always included', async () => {
    const apps = await fetchLauncherApps(vi.fn().mockResolvedValue(json({ apps: [
      { id: 'a', name: 'A', url: 'https://a.example/', icon: 'https://a.example/i.svg' },
      { id: 'b', name: 'B', url: 'javascript:alert(1)' },
      { id: 'c', name: 'C', url: 'https://c.example/', icon: 'http://insecure/i.svg' },
    ] })));
    expect(apps.map((a) => a.id)).toEqual(['a', 'c', 'aistudio']);
    expect(apps[1]?.icon).toBeUndefined();
    // admin-shell 0.1.8: a known tile always gets its embedded icon.
    expect(apps[2]?.icon).toMatch(/^data:image\/svg\+xml/);
  });
  it('falls back to the 12 built-in tiles on errors and non-200', async () => {
    expect(FALLBACK_APPS).toHaveLength(12);
    for (const a of FALLBACK_APPS) expect(a.icon, a.id).toMatch(/^data:image\/svg\+xml/);
    expect((await fetchLauncherApps(vi.fn().mockRejectedValue(new Error('offline')))).length).toBe(12);
    expect((await fetchLauncherApps(vi.fn().mockResolvedValue(new Response('', { status: 503 })))).length).toBe(12);
  });
  it('built-in list includes AI Studio, under Products', () => {
    expect(FALLBACK_APPS.find((a) => a.id === 'aistudio')).toMatchObject({ url: 'https://aistudio.worksuitecloud.com/', group: 'Products' });
  });
  it('is for admins only', () => {
    expect([isStaff('super_admin'), isStaff('admin'), isStaff('viewer'), isStaff(undefined)]).toEqual([true, true, false, false]);
  });
});
