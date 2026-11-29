import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { GradientBackground } from '../site/ui';
import { ApiError, get, post } from '../lib/api';
import { Alert, Button, Input } from '../components/ui';
import { Logo } from '../layout/Logo';
import { customerStartUrl } from '../lib/customerSso';

/** GET /api/auth/wsc/customer/link: the account a pending WorkSuite ID link points at. */
type LinkInfo = { email: string; has_password: boolean; needs_code: boolean };

/** Where a finished link continues: the sign-in page turns the refresh cookie into a session (?wsc=ok). */
export function afterLinkUrl(next: string | undefined): string {
  const q = new URLSearchParams({ wsc: 'ok' });
  if (next && next !== '/' && next.startsWith('/') && !next.startsWith('//')) q.set('from', next);
  return `/login?${q.toString()}`;
}

/**
 * SSO Phase C, rule 3: a WorkSuite ID with the same verified address as an existing AI Studio customer account.
 * The accounts are never merged: the person proves the account is theirs with its password (and two-step code),
 * or with a one-time link mailed to the account's address.
 */
export default function WscLink() {
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'password' | 'email' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    get<LinkInfo>('/auth/wsc/customer/link').then(setInfo).catch((e) => setGone(e instanceof Error ? e.message : 'This link request has expired.'));
  }, []);

  const fail = (e: unknown) => {
    setError(e instanceof Error ? e.message : 'Something went wrong.');
    if (e instanceof ApiError && e.status === 404) setGone(e.message);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('password'); setError(null);
    post<{ linked: boolean; next?: string }>('/auth/wsc/customer/link/password', { password, code })
      .then((r) => window.location.assign(afterLinkUrl(r.next)))
      .catch(fail)
      .finally(() => setBusy(null));
  };

  const mail = () => {
    setBusy('email'); setError(null);
    post<{ sent: boolean }>('/auth/wsc/customer/link/email').then(() => setSent(true)).catch(fail).finally(() => setBusy(null));
  };

  return (
    <main className="min-h-full overflow-hidden bg-gray-50 font-[Switzer,_ui-sans-serif,_system-ui,_sans-serif] dark:bg-slate-950">
      <GradientBackground />
      <div className="isolate flex min-h-dvh items-center justify-center p-6 lg:p-8">
        <div className="w-full max-w-md rounded-xl bg-white p-7 shadow-md ring-1 ring-black/5 sm:p-11 dark:bg-slate-900 dark:ring-white/10">
          <RouterLink to="/" title="AI Studio home" className="inline-flex"><Logo /></RouterLink>
          <h1 className="mt-8 text-base/6 font-medium text-slate-900 dark:text-white">Link your WorkSuite ID</h1>

          {gone ? (
            <div className="mt-6 space-y-5">
              <Alert tone="danger">{gone}</Alert>
              <Button variant="primary" size="lg" className="w-full" onClick={() => window.location.assign(customerStartUrl('/'))}>Continue with WorkSuite ID</Button>
              <RouterLink to="/login" className="block text-sm text-slate-500 hover:text-slate-700 dark:text-slate-400">Back to sign in</RouterLink>
            </div>
          ) : !info ? (
            <p className="mt-2 text-sm/6 text-slate-500 dark:text-slate-400">Loading…</p>
          ) : (
            <>
              <p className="mt-2 text-sm/6 text-slate-500 dark:text-slate-400">
                AI Studio already has an account for <span className="font-medium text-slate-700 dark:text-slate-200">{info.email}</span>.
                Show it is yours once, and from then on you can continue with WorkSuite ID.
              </p>
              {error && <Alert tone="danger" className="mt-6">{error}</Alert>}
              {sent && <Alert tone="success" className="mt-6">We sent a link to {info.email}. Open it within an hour. If you open it on another device, come back here and continue with WorkSuite ID.</Alert>}
              {info.has_password && (
                <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
                  <Input label="Your AI Studio password" type="password" autoComplete="current-password" required autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
                  {info.needs_code && (
                    <Input label="Authentication code (or a recovery code)" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
                  )}
                  <Button type="submit" variant="primary" size="lg" loading={busy === 'password'} disabled={busy !== null} className="w-full">Link and sign in</Button>
                </form>
              )}
              <div className={info.has_password ? 'mt-5 text-center text-sm' : 'mt-6'}>
                {info.has_password ? (
                  <button type="button" disabled={busy !== null} onClick={mail} className="font-medium text-brand-600 hover:underline dark:text-blue-400">Email me a link instead</button>
                ) : (
                  <Button variant="primary" size="lg" loading={busy === 'email'} disabled={busy !== null} onClick={mail} className="w-full">Email me a link</Button>
                )}
              </div>
              <RouterLink to="/login" className="mt-6 block text-sm text-slate-500 hover:text-slate-700 dark:text-slate-400">Cancel</RouterLink>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
