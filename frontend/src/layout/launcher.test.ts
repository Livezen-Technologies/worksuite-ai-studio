import { describe, expect, it, vi } from 'vitest';
import { FALLBACK_APPS, UNAVAILABLE, fetchLauncherApps, isStaff } from './launcher';

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

describe('launcher (Cloud Admin me/apps through AI Studio\'s API)', () => {
  it('asks AI Studio\'s own API with the web header and no token', async () => {
    const f = vi.fn().mockResolvedValue(json({ apps: [{ id: 'a', name: 'A', url: 'https://a.example/' }] }));
    await fetchLauncherApps(f);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/launcher/apps');
    expect((init.headers as Record<string, string>)['X-AIStudio-Web']).toBe('1');
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });
  it('keeps valid https apps and drops the rest, AI Studio always included', async () => {
    const apps = await fetchLauncherApps(vi.fn().mockResolvedValue(json({ apps: [
      { id: 'a', name: 'A', url: 'https://a.example/', group: 'Your apps' },
      { id: 'b', name: 'B', url: 'javascript:alert(1)' },
    ] })));
    expect(apps.map((a) => a.id)).toEqual(['a', 'aistudio']);
  });
  it('no hard-coded tiles: on errors only AI Studio, under "WorkSuite apps unavailable"', async () => {
    expect(FALLBACK_APPS).toHaveLength(1);
    expect(FALLBACK_APPS[0]).toMatchObject({ id: 'aistudio', group: UNAVAILABLE });
    for (const f of [vi.fn().mockRejectedValue(new Error('offline')), vi.fn().mockResolvedValue(json({ apps: [], error: UNAVAILABLE }, 503)), vi.fn().mockResolvedValue(json({ apps: [] }))]) {
      const apps = await fetchLauncherApps(f);
      expect(apps.map((a) => [a.id, a.group])).toEqual([['aistudio', UNAVAILABLE]]);
    }
  });
  it('is for admins only', () => {
    expect([isStaff('super_admin'), isStaff('admin'), isStaff('viewer'), isStaff(undefined)]).toEqual([true, true, false, false]);
  });
});
