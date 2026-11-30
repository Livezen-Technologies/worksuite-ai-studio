// @vitest-environment jsdom
/* F6 (worksuite-cloud docs/UNIFIED-AUTH-AUDIT.md): /login and /login/link wear the shared WorkSuite auth kit. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const config: Record<string, unknown> = {};
vi.mock('../lib/api', async (orig) => {
  const real = await orig<typeof import('../lib/api')>();
  return { ...real, get: vi.fn(async (path: string) => { if (path in config) return config[path]; throw new Error('off'); }), post: vi.fn() };
});
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ user: null, signIn: vi.fn(), signInWithPasskey: vi.fn(), completeSession: vi.fn(), restoreSession: vi.fn() }),
}));
vi.mock('../lib/webauthn', () => ({ passkeysSupported: () => true }));

import Login from './Login';
import WscLink from './WscLink';

window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;

const mount = (el: React.ReactNode) => render(<MemoryRouter>{el}</MemoryRouter>);

afterEach(() => {
  cleanup();
  for (const k of Object.keys(config)) delete config[k];
  delete document.documentElement.dataset.theme;
});

describe('sign-in on the auth kit', () => {
  it('draws the kit frame, the legal footer and the theme for the kit tokens', async () => {
    const { container } = mount(<Login />);
    expect(container.querySelector('.ws-auth')).not.toBeNull();
    const legal = screen.getByRole('navigation', { name: 'Legal' });
    for (const label of ['Privacy', 'Terms', 'Security', 'Help']) expect(legal.textContent).toContain(label);
    expect(['light', 'dark']).toContain(document.documentElement.dataset.theme);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /sign in with a passkey/i })).toBeTruthy();
    expect(screen.getByLabelText('Password').getAttribute('autocomplete')).toBe('current-password');
  });

  it('labels staff and customer WorkSuite ID buttons with the one wording and tells them apart', async () => {
    config['/auth/wsc/config'] = { enabled: true, policy: 'oneauth_optional' };
    config['/auth/wsc/customer/config'] = { enabled: true };
    window.sessionStorage.setItem('aistudio.wsc.autoTried', '1');
    mount(<Login />);
    const buttons = await screen.findAllByRole('button', { name: 'Continue with WorkSuite ID' });
    expect(buttons).toHaveLength(2);
    expect(screen.getByText('For WorkSuite staff.')).toBeTruthy();
    expect(screen.getByText(/For AI Studio customers/)).toBeTruthy();
    expect(screen.queryByText(/WorkSuite Cloud/)).toBeNull();
  });

  it('draws the link page on the kit', async () => {
    config['/auth/wsc/customer/link'] = { email: 'a@b.lk', has_password: true, needs_code: false };
    mount(<WscLink />);
    expect(await screen.findByLabelText('Your AI Studio password')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Link and sign in' })).toBeTruthy();
  });
});
