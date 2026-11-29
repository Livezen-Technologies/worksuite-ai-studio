import { describe, expect, it } from 'vitest';
import { customerStartUrl, loginNotice } from './customerSso';
import { shouldAutoSignIn } from './wscAuto';

function store(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k),
    clear: () => m.clear(), key: () => null, get length() { return m.size; } } as Storage;
}

describe('Continue with WorkSuite ID (customers)', () => {
  it('starts with the return path and the sign-up flag, never an off-site path', () => {
    expect(customerStartUrl('/')).toBe('/api/auth/wsc/customer/start');
    expect(customerStartUrl('/chat?x=1')).toBe('/api/auth/wsc/customer/start?from=%2Fchat%3Fx%3D1');
    expect(customerStartUrl('/', true)).toBe('/api/auth/wsc/customer/start?signup=1');
    expect(customerStartUrl('//evil.test')).toBe('/api/auth/wsc/customer/start');
  });

  it('shows a notice after a link in another browser or a WorkSuite ID sign-out', () => {
    expect(loginNotice(new URLSearchParams('wsc_linked=1'))).toContain('linked');
    expect(loginNotice(new URLSearchParams('signed_out=1'))).toBe('You are signed out.');
    expect(loginNotice(new URLSearchParams(''))).toBeNull();
  });

  it('does not try the silent staff sign-in on those pages', () => {
    for (const q of ['signed_out=1', 'wsc_linked=1']) {
      expect(shouldAutoSignIn({ enabled: true, signedIn: false, params: new URLSearchParams(q) }, store(), store())).toBe(false);
    }
  });
});
