import { describe, expect, it } from 'vitest';
import { STAFF_FEED, isStaff, registryFor } from './launcher';
import { CUSTOMER_FALLBACK_APPS } from './customerFallback';

describe('launcher registry', () => {
  it('staff (AI Studio admins) read the anonymous staff feed', () => {
    expect(registryFor('super_admin')).toEqual({ url: STAFF_FEED });
    expect(registryFor('admin')).toEqual({ url: 'https://account.worksuitecloud.com/launcher/v1/apps' });
  });
  it('customers get exactly the five customer tiles, never the staff feed', () => {
    expect(registryFor('customer')).toBe(CUSTOMER_FALLBACK_APPS);
    expect(CUSTOMER_FALLBACK_APPS.map((a) => [a.id, a.url])).toEqual([
      ['smtp', 'https://smtp.worksuitecloud.com/'],
      ['mail', 'https://mail.worksuitecloud.com/app/'],
      ['domain', 'https://domain.worksuitecloud.com/'],
      ['iot-portal', 'https://iot.worksuitecloud.com/'],
      ['aistudio-portal', 'https://aistudio.worksuitecloud.com/'],
    ]);
    for (const a of CUSTOMER_FALLBACK_APPS) expect(a.icon, a.id).toBeTruthy();
  });
  it('staff are admins only', () => {
    expect([isStaff('super_admin'), isStaff('admin'), isStaff('viewer'), isStaff(undefined)]).toEqual([true, true, false, false]);
  });
});
