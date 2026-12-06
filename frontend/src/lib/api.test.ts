import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, get, refreshAccess, setSessionExpiredHandler, tokens, url } from './api';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('url()', () => {
  it('prefixes /api and drops empty query values', () => {
    expect(url('/servers', { search: 'gpu', page: 2, empty: '', none: null, missing: undefined })).toBe('/api/servers?search=gpu&page=2');
    expect(url('/api/models')).toBe('/api/models');
    expect(url('apilogs', { per_page: 8 })).toBe('/api/apilogs?per_page=8');
  });
});

describe('api()', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('returns data; the session rides in the HttpOnly cookie, never an Authorization header', async () => {
    tokens.set(true);
    fetchMock.mockResolvedValueOnce(json(200, { status: 200, data: { ok: true } }));
    await expect(get('/servers')).resolves.toEqual({ ok: true });
    const h = new Headers(fetchMock.mock.calls[0][1].headers);
    expect(h.get('Authorization')).toBeNull();
    expect(h.get('X-AIStudio-Web')).toBe('1');
    expect(fetchMock.mock.calls[0][1].credentials).toBe('same-origin');
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    tokens.set(true);
    fetchMock
      .mockResolvedValueOnce(json(401, { status: 'error', message: 'expired' }))
      .mockResolvedValueOnce(json(200, { data: { expires_in: 3600 } }))
      .mockResolvedValueOnce(json(200, { data: [1, 2] }));
    await expect(get('/models')).resolves.toEqual([1, 2]);
    expect(fetchMock.mock.calls[1][0]).toBe('/api/auth/refresh');
    // The refresh token rides in the HttpOnly cookie, never in the body or localStorage.
    expect(fetchMock.mock.calls[1][1].credentials).toBe('same-origin');
    expect(fetchMock.mock.calls[1][1].body).toBe('{}');
    expect(new Headers(fetchMock.mock.calls[1][1].headers).get('X-AIStudio-Web')).toBe('1');
    expect(new Headers(fetchMock.mock.calls[2][1].headers).get('Authorization')).toBeNull();
    expect(tokens.access).toBe(true);
  });

  it('signs out when the session was revoked (refresh refused)', async () => {
    const expired = vi.fn();
    setSessionExpiredHandler(expired);
    tokens.set(true);
    fetchMock
      .mockResolvedValueOnce(json(401, { status: 'error', message: 'Unauthorized: session revoked' }))
      .mockResolvedValueOnce(json(401, { status: 'error', message: 'Your session has ended.' }));
    await expect(get('/models')).rejects.toBeInstanceOf(ApiError);
    expect(expired).toHaveBeenCalledOnce();
  });

  it('never stores a token in browser storage and drops the legacy keys', async () => {
    localStorage.setItem('aistudio.refresh', 'LEGACY');
    localStorage.setItem('aistudio.access', 'eyJ.legacy.jwt');
    vi.resetModules();
    const fresh = await import('./api');
    expect(localStorage.getItem('aistudio.refresh')).toBeNull();
    expect(localStorage.getItem('aistudio.access')).toBeNull();
    fresh.tokens.set(true);
    expect(Object.keys(localStorage).sort()).toEqual(['aistudio.session']);
    expect(localStorage.getItem('aistudio.session')).toBe('1');
    expect(sessionStorage.length).toBe(0);
    fresh.tokens.clear();
    expect(fresh.tokens.hasSession).toBe(false);
  });

  it('restores a session from the cookie alone', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { expires_in: 3600 } }));
    await expect(refreshAccess()).resolves.toBe(true);
    expect(tokens.access).toBe(true);
  });

  it('surfaces the server message and field errors', async () => {
    fetchMock.mockResolvedValueOnce(json(422, { status: 'error', message: 'Please check the server details.', data: { api_url: 'Blocked' } }));
    const err = (await api('/servers', { method: 'POST', body: {} }).catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe('Please check the server details.');
    expect(err.fields).toEqual({ api_url: 'Blocked' });
  });

  it('reports non-JSON errors (e.g. a web-server 404) with the status', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>Not Found</html>', { status: 404 }));
    await expect(get('/apilogs')).rejects.toThrow('Request failed (404)');
  });
});
