import { useState } from 'react';
import { ArrowDownTrayIcon, CheckIcon, ClipboardDocumentIcon } from '@heroicons/react/24/outline';
import { Button, Input } from './ui';
import { RECOMMENDED_APPS, TotpQr } from './TotpSetup';
import { groupKey } from '../lib/totp';

/** QR code (drawn here; the secret never leaves the page), key behind "Can't scan?", and the code, for Account → Security. */
export function TotpEnrol({ secret, uri, code, onCode, error }: { secret: string; uri: string; code: string; onCode: (v: string) => void; error?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(secret).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
        <li>Open an authenticator app ({RECOMMENDED_APPS.join(', ')}…).</li>
        <li>Scan this QR code — or, on your phone, <a href={uri} className="font-medium text-brand-600 hover:underline dark:text-blue-400">open it in the app</a>.</li>
        <li>Type the 6-digit code it shows.</li>
      </ol>
      <div className="flex justify-center">
        <div className="rounded-xl bg-white p-2 ring-1 ring-slate-200 dark:ring-white/10"><TotpQr uri={uri} size={168} /></div>
      </div>
      <details className="rounded-md ring-1 ring-slate-200 ring-inset dark:ring-white/10">
        <summary className="cursor-pointer px-3 py-2.5 text-sm font-medium text-brand-600 dark:text-blue-400">Can’t scan? Enter the key instead</summary>
        <div className="flex items-center gap-2 px-3 pb-3">
          <code className="flex-1 font-mono text-sm tracking-wider break-all text-slate-900 dark:text-white">{groupKey(secret)}</code>
          <Button size="sm" variant="ghost" icon={copied ? CheckIcon : ClipboardDocumentIcon} onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
        </div>
      </details>
      <Input
        label="6-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        required
        autoFocus
        value={code}
        onChange={(e) => onCode(e.target.value.replace(/[^\d ]/g, ''))}
        error={error}
      />
    </div>
  );
}

/** One-time recovery codes, shown once after 2FA is turned on or the codes are regenerated. */
export function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');
  const download = () => {
    const href = URL.createObjectURL(new Blob([`WorkSuite AI Studio recovery codes\nEach code works once.\n\n${text}\n`], { type: 'text/plain' }));
    Object.assign(document.createElement('a'), { href, download: 'aistudio-recovery-codes.txt' }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        If you lose your phone, sign in with one of these codes instead of an authenticator code. Each works once. Store them somewhere safe — they won't be shown again.
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-md bg-slate-50 p-3 font-mono text-sm text-slate-900 ring-1 ring-slate-200 ring-inset dark:bg-white/5 dark:text-white dark:ring-white/10">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex gap-2">
        <Button size="sm" icon={copied ? CheckIcon : ClipboardDocumentIcon} onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</Button>
        <Button size="sm" icon={ArrowDownTrayIcon} onClick={download}>Download</Button>
      </div>
    </div>
  );
}
