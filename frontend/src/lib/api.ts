/**
 * The WorkSuite AI Studio API client. Every JSON endpoint answers `{ status, message, data }`
 * (BaseApiController); `api()` returns `data` and throws ApiError with the server's message.
 * A 401 refreshes the access token once (POST /api/auth/refresh) and retries.
 */
export class ApiError extends Error {
  constructor(message: string, public status: number, public data?: unknown) {
    super(message);
  }
  /** Field errors from a 422, as `{ field: message }`. */
  get fields(): Record<string, string> {
    return this.data && typeof this.data === 'object' ? (this.data as Record<string, string>) : {};
  }
}

/** Non-secret hint that this browser was signed in, so a reload knows to try restoring the session. */
const HINT = 'aistudio.session';
/** Older builds kept the access JWT (and before that the refresh token) here; drop them for upgrading users. */
const LEGACY = ['aistudio.access', 'aistudio.refresh'];
LEGACY.forEach((k) => write(k, null));

/** Sent on every call: the server answers sign-ins with HttpOnly cookies only, and it proves a cookie write is ours (CSRF). */
export const WEB_HEADER = 'X-AIStudio-Web';

/**
 * No token is readable by script (roadmap SSO-ONEAUTH): the server keeps the access JWT in the HttpOnly
 * `aistudio_access` cookie (Path=/api) and the refresh JWT in `aistudio_refresh` (Path=/api/auth). Page script
 * only knows whether it believes it is signed in.
 */
let signedIn = false;
export const tokens = {
  /** True once a session is known in this tab (no token: the cookie is HttpOnly). */
  get access() { return signedIn; },
  /** True when this browser was signed in, i.e. session cookies may exist. */
  get hasSession() { return Boolean(read(HINT)); },
  set(on: boolean | string | null) {
    signedIn = Boolean(on);
    if (signedIn) write(HINT, '1');
  },
  clear() { signedIn = false; write(HINT, null); },
};

function read(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}
function write(k: string, v: string | null) {
  try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ }
}

/** Called when the session cannot be refreshed; AuthProvider points it at sign-out. */
export let onSessionExpired: () => void = () => {};
export function setSessionExpiredHandler(fn: () => void) { onSessionExpired = fn; }

let refreshing: Promise<boolean> | null = null;

/** POST /api/auth/refresh with the HttpOnly cookie; the new access JWT comes back as a cookie too. One in flight at a time. */
export async function refreshAccess(): Promise<boolean> {
  refreshing ??= fetch('/api/auth/refresh', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', [WEB_HEADER]: '1' },
    body: '{}',
  })
    .then((r) => {
      tokens.set(r.ok);
      return r.ok;
    })
    .catch(() => false)
    .finally(() => { refreshing = null; });
  return refreshing;
}

/** Refresh the access token now (for XHR uploads, which cannot go through authFetch). */
export async function renewSession(): Promise<boolean> {
  const ok = await refreshAccess();
  if (!ok) onSessionExpired();
  return ok;
}

export type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
}

export function url(path: string, query?: Query): string {
  const p = path === '/api' || path.startsWith('/api/') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return s ? `${p}?${s}` : p;
}

/** Raw fetch with auth and one refresh-and-retry; used directly for streams and downloads. */
export async function authFetch(path: string, init: RequestInit & { query?: Query } = {}): Promise<Response> {
  const go = () => {
    const headers = new Headers(init.headers);
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    headers.set(WEB_HEADER, '1');
    return fetch(url(path, init.query), { ...init, headers, credentials: 'same-origin' });
  };
  let res = await go();
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await refreshAccess()) res = await go();
    else onSessionExpired();
  }
  return res;
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const res = await authFetch(path, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    query: opts.query,
    signal: opts.signal,
    headers: opts.body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
    body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
  });
  let body: { status?: string; message?: string; data?: unknown } | null = null;
  try { body = await res.json(); } catch { /* empty or non-JSON */ }
  if (!res.ok || body?.status === 'error') {
    throw new ApiError(body?.message || `Request failed (${res.status})`, res.status, body?.data);
  }
  // null, never undefined: React Query treats an undefined result as an error ("data is undefined").
  return (body?.data ?? null) as T;
}

export const get = <T>(path: string, query?: Query) => api<T>(path, { query });
export const post = <T>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const put = <T>(path: string, body: unknown = {}) => api<T>(path, { method: 'PUT', body });
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' });

/**
 * Read an NDJSON stream (chat, generate, model create/pull). Calls `onLine` for each parsed line.
 */
export async function streamNdjson(path: string, body: unknown, onLine: (line: Record<string, unknown>) => void, signal?: AbortSignal) {
  const res = await authFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = `Request failed (${res.status})`;
    try { msg = (await res.json())?.message ?? msg; } catch { /* stream */ }
    throw new ApiError(msg, res.status);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) try { onLine(JSON.parse(line)); } catch { /* partial or non-JSON */ }
    }
  }
  if (buf.trim()) try { onLine(JSON.parse(buf)); } catch { /* ignore */ }
}

/** Download an authenticated file (dataset export, training kit). */
export async function download(path: string, fallbackName: string) {
  const res = await authFetch(path, { headers: { Accept: '*/*' } });
  if (!res.ok) throw new ApiError(`Download failed (${res.status})`, res.status);
  const cd = res.headers.get('Content-Disposition') ?? '';
  const name = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(cd)?.[1] ?? fallbackName;
  const href = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href, download: decodeURIComponent(name) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export interface Paged<T> { rows: T[]; total: number; page: number; per_page: number }
