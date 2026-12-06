import { describe, expect, it } from 'vitest';
import { STAFF_FEED, isStaff, registryFor, selfApp } from './launcher';

describe('launcher registry (managed in Cloud Admin, no hard-coded tiles)', () => {
  it('staff read the anonymous staff feed; only AI Studio itself if it fails', () => {
    expect(registryFor('super_admin')).toEqual({ url: STAFF_FEED, fallbackApps: [selfApp()] });
  });
  it('customers: no OneAuth token to forward, so the registry is unavailable (no tiles invented)', async () => {
    const r = registryFor('customer') as () => Promise<unknown>;
    await expect(r()).rejects.toThrow(/unavailable/);
  });
  it('the self tile is AI Studio on this origin', () => {
    expect(selfApp('https://aistudio.example')).toMatchObject({ id: 'aistudio', url: 'https://aistudio.example/' });
  });
  it('staff are admins only', () => {
    expect([isStaff('super_admin'), isStaff('admin'), isStaff('viewer'), isStaff(undefined)]).toEqual([true, true, false, false]);
  });
});
