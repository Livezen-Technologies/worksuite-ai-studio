// @vitest-environment jsdom
/* The enforced two-factor set-up inside /login: QR from the server's URI, auto-submit, start over, recovery codes. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const post = vi.fn();
vi.mock('../lib/api', async (orig) => {
  const real = await orig<typeof import('../lib/api')>();
  return { ...real, get: vi.fn(async () => { throw new Error('off'); }), post: (...a: unknown[]) => post(...a) };
});
const completeSession = vi.fn();
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ user: null, signIn: vi.fn(async () => ({ step: 'setup', mfaToken: 'mfa-1' })), signInWithPasskey: vi.fn(), completeSession, restoreSession: vi.fn() }),
}));
vi.mock('../lib/webauthn', () => ({ passkeysSupported: () => false }));

import Login from './Login';
import { ApiError } from '../lib/api';
import { qrPath } from '../lib/totp';

window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;

const uri = (s: string) => `otpauth://totp/WorkSuite%3Aowner%40example.com?secret=${s}&issuer=WorkSuite&algorithm=SHA1&digits=6&period=30`;
const KEY1 = 'AAAABBBBCCCCDDDDEEEEFFFFGGGGHHHH';
const KEY2 = 'IIIIJJJJKKKKLLLLMMMMNNNNOOOOPPPP';
const answer = (s: string, t: string) => ({ secret: s, uri: uri(s), setup_token: t, expires_in: 900, period: 30, server_time: Math.floor(Date.now() / 1000) });

let logs: string[] = [];
beforeEach(() => {
  logs = [];
  for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
});
afterEach(() => { cleanup(); post.mockReset(); completeSession.mockReset(); vi.restoreAllMocks(); });

async function toSetup() {
  render(<MemoryRouter><Login /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'owner@example.com' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign in' })); });
  await screen.findByRole('heading', { name: 'Set up two-factor authentication' });
}

const qrD = () => document.querySelector('[data-testid="qr-modules"]')!.getAttribute('d');
const paste = (v: string) => fireEvent.paste(screen.getAllByLabelText(/digit \d of 6/i)[0], { clipboardData: { getData: () => v } });

describe('enforced set-up at sign-in', () => {
  it('draws the QR for the server’s URI, sends a pasted code by itself, then shows the recovery codes', async () => {
    post.mockImplementation(async (path: string) => {
      if (path === '/auth/mfa/setup') return answer(KEY1, 'setup-1');
      if (path === '/auth/mfa/setup/confirm') return { user: { id: 1 }, access_token: 'a', recovery_codes: ['aaaaa-bbbbb', 'ccccc-ddddd'] };
      throw new Error(path);
    });
    await toSetup();
    expect(qrD()).toBe(qrPath(uri(KEY1)).d);
    expect(screen.getByRole('link', { name: /open in authenticator app/i }).getAttribute('href')).toBe(uri(KEY1));

    await act(async () => { paste('123456'); });
    expect(post).toHaveBeenCalledWith('/auth/mfa/setup/confirm', { mfa_token: 'mfa-1', setup_token: 'setup-1', code: '123456' });
    expect(post.mock.calls.filter(([p]) => p === '/auth/mfa/setup/confirm')).toHaveLength(1);

    await screen.findByRole('heading', { name: 'Save your recovery codes' });
    const go = screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/i saved these codes/i));
    fireEvent.click(go);
    expect(completeSession).toHaveBeenCalled();
    expect(logs.join('\n')).not.toContain(KEY1);
  });

  it('start over fetches a new key, redraws the QR and confirms with the new token', async () => {
    let n = 0;
    post.mockImplementation(async (path: string) => {
      if (path === '/auth/mfa/setup') return ++n === 1 ? answer(KEY1, 'setup-1') : answer(KEY2, 'setup-2');
      if (path === '/auth/mfa/setup/confirm') return { user: { id: 1 }, recovery_codes: ['aaaaa-bbbbb'] };
      throw new Error(path);
    });
    await toSetup();
    const first = qrD();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /start over · get a new key/i })); });
    await waitFor(() => expect(qrD()).not.toBe(first));
    expect(qrD()).toBe(qrPath(uri(KEY2)).d);
    expect(screen.getByText(/old one no longer works/i)).toBeTruthy();
    await act(async () => { paste('654321'); });
    expect(post).toHaveBeenLastCalledWith('/auth/mfa/setup/confirm', { mfa_token: 'mfa-1', setup_token: 'setup-2', code: '654321' });
  });

  it('a wrong code clears the boxes and explains the clock; a replaced key offers a new one', async () => {
    let confirm = 0;
    post.mockImplementation(async (path: string) => {
      if (path === '/auth/mfa/setup') return answer(KEY1, 'setup-1');
      if (path === '/auth/mfa/setup/confirm') {
        if (++confirm === 1) throw new ApiError('That code did not match. Check that your phone sets its date and time automatically, then enter the newest code.', 422, { code: 'Invalid code.', server_time: Math.floor(Date.now() / 1000) });
        throw new ApiError('This set-up key was replaced or has expired. Get a new key and scan it again.', 409, { setup: 'expired' });
      }
      throw new Error(path);
    });
    await toSetup();
    await act(async () => { paste('000000'); });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('date and time automatically');
    expect(alert.textContent).toMatch(/Our time now/);
    for (const b of screen.getAllByLabelText(/digit \d of 6/i)) expect((b as HTMLInputElement).value).toBe('');

    await act(async () => { paste('111111'); });
    expect(await screen.findByRole('button', { name: 'Get a new key' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Set up two-factor authentication' })).toBeTruthy(); // stays on the step
  });
});
