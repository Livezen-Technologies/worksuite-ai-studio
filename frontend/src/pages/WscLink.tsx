import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { ApiError, get, post } from '../lib/api';
import { Alert, Button, Field, PasswordField, linkCls } from '../auth-kit';
import { AuthFrame, WORKSUITE_ID_LABEL, WorkSuiteMark } from './AuthFrame';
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
    <AuthFrame
      title="Link your WorkSuite ID"
      sub={info && !gone ? <>AI Studio already has an account for <span className="font-semibold text-[var(--p-text)]">{info.email}</span>. Show it is yours once, and from then on you can continue with WorkSuite ID.</> : undefined}
    >
      {gone ? (
        <>
          <Alert tone="error">{gone}</Alert>
          <Button type="button" onClick={() => window.location.assign(customerStartUrl('/'))}><WorkSuiteMark />{WORKSUITE_ID_LABEL}</Button>
          <RouterLink to="/login" className={`${linkCls} self-start text-[13.5px]`}>Back to sign in</RouterLink>
        </>
      ) : !info ? (
        <p className="text-[14px] text-[var(--p-muted)]" role="status">Loading…</p>
      ) : (
        <>
          {error && <Alert tone="error">{error}</Alert>}
          {sent && <Alert tone="ok">We sent a link to {info.email}. Open it within an hour. If you open it on another device, come back here and continue with WorkSuite ID.</Alert>}
          {info.has_password && (
            <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
              <PasswordField id="link-password" label="Your AI Studio password" autoComplete="current-password" autoFocus value={password} onChange={setPassword} />
              {info.needs_code && (
                <Field id="link-code" label="Authentication code (or a recovery code)" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
              )}
              <Button busy={busy === 'password'} disabled={busy !== null}>Link and sign in</Button>
            </form>
          )}
          {info.has_password ? (
            <button type="button" disabled={busy !== null} onClick={mail} className={`${linkCls} self-center text-[13.5px]`}>Email me a link instead</button>
          ) : (
            <Button type="button" busy={busy === 'email'} disabled={busy !== null} onClick={mail}>Email me a link</Button>
          )}
          <RouterLink to="/login" className={`${linkCls} self-start text-[13.5px]`}>Cancel</RouterLink>
        </>
      )}
    </AuthFrame>
  );
}
