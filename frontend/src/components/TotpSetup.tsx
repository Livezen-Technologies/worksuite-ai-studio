import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Button, Checkbox, OtpInput, linkCls } from '../auth-kit';
import { CLOCK_HELP, groupKey, qrPath, secondsLeft, serverClock } from '../lib/totp';

/*
 * Adding an authenticator app at sign-in, on the WorkSuite auth kit: 1 install an app, 2 scan the QR code (drawn
 * here, from the otpauth:// URI — the secret never leaves the page), 3 type the code, which sends itself once six
 * digits are in. The key sits behind "Can't scan?", "Open in authenticator app" is the deep link for a phone, and
 * "Get a new key" starts over with a fresh secret (the server kills the old one).
 */

export const RECOMMENDED_APPS = ['Google Authenticator', 'Microsoft Authenticator', 'Apple Passwords', '1Password'];

/** The QR code for an otpauth:// URI, as crisp SVG on white (scanners need the light quiet zone, dark mode too). */
export function TotpQr({ uri, size = 176 }: { uri: string; size?: number }) {
  const { size: n, d } = useMemo(() => qrPath(uri), [uri]);
  return (
    <svg
      role="img"
      aria-label="QR code to scan with your authenticator app"
      viewBox={`0 0 ${n} ${n}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="block rounded-[10px]"
    >
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#0b1220" data-testid="qr-modules" />
    </svg>
  );
}

/** Ticks once a second while mounted. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The 30 s code window as a ring that empties; the number is the seconds left on the server's clock. */
export function CountdownRing({ offsetMs, period = 30 }: { offsetMs: number; period?: number }) {
  const now = useNow();
  const left = secondsLeft(now, offsetMs, period);
  const r = 15;
  const c = 2 * Math.PI * r;
  const low = left <= 5;
  return (
    <span className="inline-flex items-center gap-2 text-[12.5px] text-[var(--p-muted)]">
      <svg viewBox="0 0 36 36" className="size-7 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r={r} fill="none" stroke="var(--p-line)" strokeWidth="3.5" />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          stroke={low ? 'var(--p-warn-ink)' : 'var(--p-brand)'}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - left / period)}
          className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-1000 motion-safe:ease-linear"
        />
      </svg>
      <span aria-hidden data-testid="countdown">New code in {left} s</span>
      <span className="sr-only">Codes change every {period} seconds.</span>
    </span>
  );
}

function StepHead({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden
        className="grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-bold"
        style={{ background: 'color-mix(in srgb, var(--p-brand) 14%, transparent)', color: 'var(--p-brand)' }}
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <h2 className="text-[15px] font-semibold leading-snug">
          <span className="sr-only">Step {n} of 3: </span>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

const pill =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-[var(--p-line)] bg-[var(--p-surface)] px-4 text-[13.5px] font-semibold text-[var(--p-text)] transition-colors hover:bg-[var(--p-raised)] focus-visible:outline-none focus-visible:shadow-[0_0_0_4px_var(--ws-auth-ring)]';

function CopyButton({ text, label = 'Copy', done = 'Copied' }: { text: string; label?: string; done?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      },
      () => setCopied(false),
    );
  return (
    <button type="button" onClick={copy} className={pill} aria-live="polite">
      {copied ? done : label}
    </button>
  );
}

export type TotpSetupError = { message: string; kind: 'code' | 'expired' | 'other' } | null;

export function TotpSetup({
  secret,
  uri,
  account,
  offsetMs,
  code,
  onCode,
  onSubmit,
  onRestart,
  onBack,
  busy,
  restarting,
  error,
  renewed,
}: {
  secret: string;
  uri: string;
  account: string;
  /** Server clock minus this device's clock, in ms. */
  offsetMs: number;
  code: string;
  onCode: (v: string) => void;
  onSubmit: (code: string) => void;
  onRestart: () => void;
  onBack: () => void;
  busy: boolean;
  restarting: boolean;
  error: TotpSetupError;
  /** True right after "Get a new key" issued a fresh secret. */
  renewed?: boolean;
}) {
  const now = useNow();
  const ready = code.length === 6;
  const form = useRef<HTMLFormElement>(null);
  // After a wrong code the boxes are empty again: put the cursor back in the first one for the next code.
  useEffect(() => {
    if (error?.kind === 'code' && !busy) form.current?.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')?.focus();
  }, [error, busy]);
  return (
    <form
      ref={form}
      className="flex flex-col gap-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) onSubmit(code);
      }}
    >
      <ol className="flex flex-col gap-6" aria-label="Set up steps">
        <li>
          <StepHead n={1} title="Install an authenticator app">
            <p className="mt-1 text-[13px] text-[var(--p-muted)]">Any app that reads QR codes works. Already have one? Go on to step 2.</p>
            <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Recommended apps">
              {RECOMMENDED_APPS.map((a) => (
                <li key={a} className="rounded-full border border-[var(--p-line)] bg-[var(--p-raised)] px-2.5 py-1 text-[12px] font-medium">
                  {a}
                </li>
              ))}
            </ul>
          </StepHead>
        </li>

        <li>
          <StepHead n={2} title="Scan the QR code">
            <p className="mt-1 text-[13px] text-[var(--p-muted)]">In the app, choose Add account (+), then Scan a QR code.</p>
            <div className="mt-3 flex flex-col items-center gap-3 rounded-[14px] border border-[var(--p-line)] bg-[var(--p-raised)] p-4">
              <div className="rounded-[12px] bg-white p-2 shadow-sm ring-1 ring-black/5">
                <TotpQr uri={uri} />
              </div>
              <p className="text-center text-[12.5px] text-[var(--p-muted)]">
                Shows in your app as <b className="font-semibold text-[var(--p-text)]">WorkSuite</b>
                {account && (
                  <>
                    {' '}· <span className="[overflow-wrap:anywhere]">{account}</span>
                  </>
                )}
              </p>
              <a href={uri} className={`${pill} w-full`}>
                Open in authenticator app
                <span className="sr-only"> (on this phone)</span>
              </a>
            </div>
            <details className="group mt-3 rounded-[12px] border border-[var(--p-line)] open:bg-[var(--p-raised)]">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-[12px] px-3.5 text-[13.5px] font-semibold text-[var(--p-brand)] focus-visible:outline-none focus-visible:shadow-[0_0_0_4px_var(--ws-auth-ring)] [&::-webkit-details-marker]:hidden">
                Can’t scan? Enter the key instead
                <svg viewBox="0 0 20 20" className="size-4 transition-transform group-open:rotate-180" fill="currentColor" aria-hidden>
                  <path d="M5.2 7.2a.75.75 0 0 1 1.06 0L10 10.94l3.74-3.74a.75.75 0 1 1 1.06 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0L5.2 8.26a.75.75 0 0 1 0-1.06Z" />
                </svg>
              </summary>
              <div className="flex flex-col gap-3 px-3.5 pb-3.5">
                <p className="text-[12.5px] text-[var(--p-muted)]">Choose “Enter a setup key”, type this key, and pick Time-based.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <code
                    data-testid="setup-key"
                    className="mono min-w-0 flex-1 select-all break-all rounded-[10px] border border-[var(--p-line)] bg-[var(--p-surface)] px-3 py-2.5 text-[15px] font-semibold tracking-[0.08em]"
                  >
                    {groupKey(secret)}
                  </code>
                  <CopyButton text={secret} label="Copy key" />
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px] text-[var(--p-muted)]">
                  <dt>Account</dt>
                  <dd className="break-all text-[var(--p-text)]">{account || '—'}</dd>
                  <dt>Type</dt>
                  <dd className="text-[var(--p-text)]">Time-based · 6 digits · every 30 s</dd>
                </dl>
                <p className="text-[12px] text-[var(--p-muted)]">Keep this key private: anyone who has it can make your codes.</p>
              </div>
            </details>
          </StepHead>
        </li>

        <li>
          <StepHead n={3} title="Enter the 6-digit code">
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] text-[var(--p-muted)]">It sends as soon as all six digits are in.</p>
              <CountdownRing offsetMs={offsetMs} />
            </div>
            <div className="mt-3 flex flex-col gap-3">
              <div>
                {error && (
                  <Alert tone={error.kind === 'expired' ? 'warn' : 'error'}>
                    <span className="block">{error.message}</span>
                    {error.kind === 'code' && (
                      <span className="mt-1.5 block">
                        {CLOCK_HELP}
                      </span>
                    )}
                    {error.kind === 'code' && (
                      <span className="mt-1.5 block">
                        Our time now: <b className="mono">{serverClock(now, offsetMs)}</b> — your phone should show the same.
                      </span>
                    )}
                    {error.kind === 'expired' && (
                      <button type="button" onClick={onRestart} className={`${linkCls} mt-1.5 block min-h-11 text-left`}>
                        Get a new key
                      </button>
                    )}
                  </Alert>
                )}
              </div>
              <OtpInput
                value={code}
                onChange={onCode}
                onComplete={(v) => !busy && onSubmit(v)}
                disabled={busy || restarting}
                invalid={error?.kind === 'code'}
                label="6-digit code from your app"
              />
            </div>
          </StepHead>
        </li>
      </ol>

      <div className="flex flex-col gap-3">
        <Button busy={busy} disabled={!ready || restarting}>
          {busy ? 'Checking…' : 'Turn on and continue'}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13.5px]">
          <button type="button" onClick={onBack} className={`${linkCls} min-h-11`}>
            Back
          </button>
          <button type="button" onClick={onRestart} disabled={restarting || busy} className={`${linkCls} min-h-11 disabled:opacity-60`}>
            {restarting ? 'Getting a new key…' : 'Start over · get a new key'}
          </button>
        </div>
        <div aria-live="polite" className="text-[12.5px] text-[var(--p-muted)]">
          {renewed && 'New key ready, and the old one no longer works. If you added the old one, delete it from your app and scan this code.'}
        </div>
      </div>
    </form>
  );
}

/** Recovery codes, once, right after two-factor turns on: copy, download, and an "I saved these" before going on. */
export function RecoveryCodesPanel({ codes, onContinue, appName = 'WorkSuite AI Studio' }: { codes: string[]; onContinue: () => void; appName?: string }) {
  const [saved, setSaved] = useState(false);
  const text = `${appName} recovery codes\nEach code works once. Keep them somewhere safe.\n\n${codes.join('\n')}\n`;
  const download = () => {
    const href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    Object.assign(document.createElement('a'), { href, download: 'worksuite-ai-studio-recovery-codes.txt' }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  if (codes.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="ok">Two-factor authentication is on.</Alert>
        <Button type="button" onClick={onContinue}>Continue</Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="warn">
        If you lose your phone, each of these codes signs you in once. They are shown only now — we keep only a fingerprint.
      </Alert>
      <ul
        aria-label="Recovery codes"
        className="mono grid grid-cols-2 gap-x-4 gap-y-2 rounded-[12px] border border-[var(--p-line)] bg-[var(--p-raised)] p-4 text-[14.5px] font-semibold tracking-[0.04em]"
      >
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <CopyButton text={codes.join('\n')} label="Copy codes" />
        <button type="button" onClick={download} className={pill}>
          Download .txt
        </button>
      </div>
      <div className="flex min-h-11 items-center">
        <Checkbox checked={saved} onChange={setSaved}>
          I saved these codes somewhere safe
        </Checkbox>
      </div>
      <Button type="button" disabled={!saved} onClick={onContinue}>
        Continue
      </Button>
    </div>
  );
}
