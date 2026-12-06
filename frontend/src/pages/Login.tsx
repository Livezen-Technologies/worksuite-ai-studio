import { useEffect, useRef, useState } from 'react';
import { clearSignedOut, leadsWithWsc, shouldAutoSignIn } from '../lib/wscAuto';
import { customerStartUrl, loginNotice } from '../lib/customerSso';
import { Link as RouterLink, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth, type Session } from '../lib/auth';
import { ApiError, get, post } from '../lib/api';
import { passkeysSupported } from '../lib/webauthn';
import { RecoveryCodesPanel, TotpSetup, type TotpSetupError } from '../components/TotpSetup';
import { clockOffset } from '../lib/totp';
import { Alert, Button, Divider, Field, PasskeyButton, PasswordField, linkCls } from '../auth-kit';
import { AuthFrame, WORKSUITE_ID_LABEL, WorkSuiteMark } from './AuthFrame';

/** password → (mfa | setup → codes) → signed in. */
type Step =
  | { kind: 'password' }
  | { kind: 'mfa'; mfaToken: string; recovery: boolean }
  | { kind: 'setup'; mfaToken: string; secret: string; uri: string; setupToken: string; offsetMs: number; renewed: boolean }
  | { kind: 'codes'; session: Session };

type Busy = 'password' | 'passkey' | 'code' | 'wsc' | 'newkey' | null;

type SetupAnswer = { secret: string; uri: string; setup_token: string; server_time?: number };

/** Where the staff "Continue with WorkSuite ID" starts (a full-page redirect through the API). */
export function wscStartUrl(from: string, silent = false): string {
  const q = new URLSearchParams();
  if (from && from !== '/') q.set('from', from);
  if (silent) q.set('silent', '1');
  const s = q.toString();
  return `/api/auth/wsc/start${s ? `?${s}` : ''}`;
}

/** The set-up step from an /auth/mfa/setup answer. */
function toSetup(mfaToken: string, d: SetupAnswer, renewed: boolean): Extract<Step, { kind: 'setup' }> {
  return { kind: 'setup', mfaToken, secret: d.secret, uri: d.uri, setupToken: d.setup_token, offsetMs: clockOffset(d.server_time), renewed };
}

export default function Login() {
  const { user, signIn, signInWithPasskey, completeSession, restoreSession } = useAuth();
  const [params, setParams] = useSearchParams();
  const [wscEnabled, setWscEnabled] = useState(false);
  // WSC_SSO_POLICY oneauth_preferred / oneauth_required: the WorkSuite Cloud button leads and the password
  // form sits behind "Use a password instead" (?local=1 shows it straight away).
  const [wscFirst, setWscFirst] = useState(false);
  // oneauth_required: the password form is only the emergency path (WSC_SSO_BREAKGLASS accounts).
  const [wscRequired, setWscRequired] = useState(false);
  const wscHandled = useRef(false);
  // SSO Phase C: customers "Continue with WorkSuite ID" (shown only when AISTUDIO_ONEAUTH_CUSTOMERS is on).
  const [customerSso, setCustomerSso] = useState(false);
  const [notice] = useState<string | null>(() => loginNotice(params));
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'password' });
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [setupError, setSetupError] = useState<TotpSetupError>(null);
  const from = (location.state as { from?: string } | null)?.from ?? params.get('from') ?? '/';

  // WorkSuite Cloud staff sign-in: show the button only when the server has it configured,
  // finish a sign-in that came back (?wsc=ok), show its error (?wsc_error=), or try silently on load
  // (once per tab; not after an explicit sign-out or with ?local=1). ?sso=1 from the launcher is harmless.
  useEffect(() => {
    if (wscHandled.current) return;
    wscHandled.current = true;
    const err = params.get('wsc_error');
    if (err) { setError(err); setParams({}, { replace: true }); }
    if (params.get('wsc') === 'ok') {
      setBusy('wsc');
      restoreSession()
        .then(() => navigate(from.startsWith('/') && !from.startsWith('//') ? from : '/', { replace: true }))
        .catch((e) => { setError(e instanceof Error ? e.message : 'Sign-in failed.'); setParams({}, { replace: true }); })
        .finally(() => setBusy(null));
    }
    get<{ enabled: boolean; policy?: string }>('/auth/wsc/config')
      .then((d) => {
        setWscEnabled(Boolean(d.enabled));
        setWscFirst(leadsWithWsc({ enabled: Boolean(d.enabled), policy: d.policy, params }));
        setWscRequired(Boolean(d.enabled) && d.policy === 'oneauth_required');
        if (shouldAutoSignIn({ enabled: Boolean(d.enabled), signedIn: Boolean(user), params })) {
          setBusy('wsc');
          window.location.assign(wscStartUrl(from, true));
        }
      })
      .catch(() => { setWscEnabled(false); setWscFirst(false); });
    get<{ enabled: boolean }>('/auth/wsc/customer/config')
      .then((d) => setCustomerSso(Boolean(d.enabled)))
      .catch(() => setCustomerSso(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (user) return <Navigate to={from} replace />;

  const run = async (which: Exclude<Busy, null>, fn: () => Promise<void>) => {
    setBusy(which); setError(null); setFields({}); setSetupError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
      if (step.kind === 'setup') {
        setCode('');
        const d = err instanceof ApiError ? err.fields : {};
        const kind = d.setup === 'expired' ? 'expired' : d.code ? 'code' : 'other';
        setSetupError({ message: err instanceof Error ? err.message : 'Could not turn it on.', kind });
        // The server's clock came back with a wrong code: recentre the countdown and the "our time" line on it.
        if (d.server_time) setStep((s) => (s.kind === 'setup' ? { ...s, offsetMs: clockOffset(d.server_time) } : s));
      }
      if (err instanceof ApiError) {
        setFields(err.fields);
        // An expired 2FA step token sends them back to the password form.
        if (err.status === 401 && step.kind !== 'password') { setStep({ kind: 'password' }); setCode(''); }
      }
    } finally {
      setBusy(null);
    }
  };

  const submitPassword = (e: React.FormEvent) => {
    e.preventDefault();
    run('password', async () => {
      const r = await signIn(email.trim(), password);
      clearSignedOut();
      setCode('');
      if (r.step === 'done') navigate(from, { replace: true });
      else if (r.step === 'mfa') setStep({ kind: 'mfa', mfaToken: r.mfaToken, recovery: false });
      else setStep(toSetup(r.mfaToken, await post<SetupAnswer>('/auth/mfa/setup', { mfa_token: r.mfaToken }), false));
    });
  };

  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    run('code', async () => {
      if (step.kind === 'mfa') {
        completeSession(await post<Session>('/auth/mfa', { mfa_token: step.mfaToken, code }));
        navigate(from, { replace: true });
      }
    });
  };

  /** Turn on with a code (the six boxes send it themselves once full). */
  const confirmSetup = (value: string) => {
    if (step.kind !== 'setup' || busy !== null) return;
    const s = step;
    run('code', async () => {
      setStep({ kind: 'codes', session: await post<Session>('/auth/mfa/setup/confirm', { mfa_token: s.mfaToken, setup_token: s.setupToken, code: value }) });
    });
  };

  /** "Start over · get a new key": a fresh secret; the server stops honouring the old one. */
  const newKey = () => {
    if (step.kind !== 'setup' || busy !== null) return;
    const s = step;
    setCode('');
    run('newkey', async () => setStep(toSetup(s.mfaToken, await post<SetupAnswer>('/auth/mfa/setup', { mfa_token: s.mfaToken }), true)));
  };

  const continueWithWorkSuiteId = (signup: boolean) => { setBusy('wsc'); window.location.assign(customerStartUrl(from, signup)); };
  // Staff (WSC_SSO_POLICY) and customers (AISTUDIO_ONEAUTH_CUSTOMERS) are two OneAuth clients with the one wording,
  // so each button is described by the line under it.
  const startStaff = () => { setBusy('wsc'); clearSignedOut(); window.location.assign(wscStartUrl(from)); };
  const staffButton = (lead: boolean) => (
    <div className="flex flex-col gap-2">
      <Button type="button" tone={lead ? 'primary' : 'outline'} busy={busy === 'wsc'} disabled={busy !== null} onClick={startStaff}>
        <WorkSuiteMark />
        {WORKSUITE_ID_LABEL}
      </Button>
      {customerSso && <p className="text-center text-[12.5px] text-[var(--p-muted)]">For WorkSuite staff.</p>}
    </div>
  );
  const customerButtons = customerSso && (
    <div className="flex flex-col gap-2">
      <Divider>Customers</Divider>
      <Button type="button" tone="outline" busy={busy === 'wsc'} disabled={busy !== null} onClick={() => continueWithWorkSuiteId(false)}>
        <WorkSuiteMark />
        {WORKSUITE_ID_LABEL}
      </Button>
      <p className="text-center text-[13px] text-[var(--p-muted)]">
        For AI Studio customers. New here?{' '}
        <button type="button" disabled={busy !== null} onClick={() => continueWithWorkSuiteId(true)} className={linkCls}>Create a WorkSuite ID</button>
      </p>
    </div>
  );

  const passkey = () => run('passkey', async () => { await signInWithPasskey(); clearSignedOut(); navigate(from, { replace: true }); });
  const back = () => { setStep({ kind: 'password' }); setCode(''); setError(null); setFields({}); setSetupError(null); };

  const heading = {
    password: 'Sign in to AI Studio',
    mfa: 'Two-factor authentication',
    setup: 'Set up two-factor authentication',
    codes: 'Save your recovery codes',
  }[step.kind];
  const sub = {
    password: 'Manage your models, nodes, gateway and teams.',
    mfa: step.kind === 'mfa' && step.recovery ? 'Enter one of your recovery codes.' : 'Enter the 6-digit code from your authenticator app.',
    setup: 'Your administrator requires a second step when you sign in. It takes about a minute.',
    codes: 'Two-factor authentication is on.',
  }[step.kind];

  return (
    <AuthFrame
      title={heading}
      sub={sub}
      footer={<RouterLink to="/" className={linkCls}>About AI Studio</RouterLink>}
    >
      {notice && step.kind === 'password' && <Alert tone="info">{notice}</Alert>}

      {step.kind === 'password' && wscFirst && (
        <>
          {error && <Alert tone="error">{error}</Alert>}
          {staffButton(true)}
          <button type="button" onClick={() => { setWscFirst(false); setError(null); }} className={`${linkCls} self-center text-[13.5px]`}>{wscRequired ? 'Emergency administrator sign-in' : 'Use a password instead'}</button>
          {customerButtons}
        </>
      )}

      {step.kind === 'password' && !wscFirst && (
        <>
          <form onSubmit={submitPassword} className="flex flex-col gap-4" noValidate>
            {error && <Alert tone="error">{error}</Alert>}
            {wscRequired && <Alert tone="info">Emergency sign-in for break-glass administrators only. Every use is recorded in the audit log.</Alert>}
            <Field id="login-email" label="Email address" type="email" autoComplete="username webauthn" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
            <PasswordField id="login-password" label="Password" autoComplete="current-password" value={password} onChange={setPassword} error={fields.password} />
            <Button busy={busy === 'password'} disabled={busy !== null}>Sign in</Button>
          </form>
          {(wscEnabled || (passkeysSupported() && !wscRequired)) && <Divider />}
          {wscEnabled && staffButton(false)}
          {passkeysSupported() && !wscRequired && <PasskeyButton onClick={passkey} busy={busy === 'passkey'} />}
          {customerButtons}
        </>
      )}

      {step.kind === 'mfa' && (
        <form onSubmit={submitCode} className="flex flex-col gap-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          {step.recovery ? (
            <Field key="recovery" id="login-recovery" label="Recovery code" autoComplete="off" placeholder="xxxxx-xxxxx" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} error={fields.code} />
          ) : (
            <Field key="totp" id="login-totp" label="Authentication code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} error={fields.code} />
          )}
          <Button busy={busy === 'code'}>Verify</Button>
          <div className="flex justify-between text-[13.5px]">
            <button type="button" onClick={back} className={linkCls}>Back</button>
            <button type="button" onClick={() => { setStep({ ...step, recovery: !step.recovery }); setCode(''); setError(null); }} className={linkCls}>
              {step.recovery ? 'Use authenticator code' : 'Use a recovery code'}
            </button>
          </div>
        </form>
      )}

      {step.kind === 'setup' && (
        <TotpSetup
          key={step.setupToken}
          secret={step.secret}
          uri={step.uri}
          account={email.trim()}
          offsetMs={step.offsetMs}
          code={code}
          onCode={(v) => { setCode(v); if (setupError?.kind === 'code') setSetupError(null); }}
          onSubmit={confirmSetup}
          onRestart={newKey}
          onBack={back}
          busy={busy === 'code'}
          restarting={busy === 'newkey'}
          error={setupError ?? (error ? { message: error, kind: 'other' } : null)}
          renewed={step.renewed}
        />
      )}

      {step.kind === 'codes' && (
        <RecoveryCodesPanel
          codes={step.session.recovery_codes ?? []}
          onContinue={() => { completeSession(step.session); navigate(from, { replace: true }); }}
        />
      )}
    </AuthFrame>
  );
}
