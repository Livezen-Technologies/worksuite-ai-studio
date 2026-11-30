import { useEffect, useState, type ReactNode } from 'react';
import { AuthBrandPanel, AuthCard, AuthFooter, AuthTitle, DEFAULT_LEGAL, WorkSuiteLogo } from '../auth-kit';
import { useTheme } from '../lib/theme';

/** The one wording for the OneAuth button in every WorkSuite app (owner, 2026-11-29). */
export const WORKSUITE_ID_LABEL = 'Continue with WorkSuite ID';

/** The brand panel's copy: only what AI Studio really does today. */
const PANEL = {
  eyebrow: 'WorkSuite AI Studio',
  headline: 'Your models, nodes and gateway in one place',
  body: 'Sign in to manage your models, compute nodes, the API gateway and your team.',
  points: ['Passkeys and two-factor sign-in', 'Recovery codes if you lose your phone'],
};

const systemDark = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;

/** The WorkSuite mark's blocks, small, for the WorkSuite ID buttons. */
export function WorkSuiteMark() {
  return (
    <svg viewBox="0 0 30 30" className="size-4 shrink-0" aria-hidden="true">
      <rect x="10" y="0" width="10" height="10" fill="#0a6cff" />
      <rect x="20" y="0" width="10" height="10" fill="#00daf2" />
      <rect x="0" y="10" width="10" height="10" fill="#0a6cff" />
      <rect x="10" y="10" width="10" height="10" fill="#001842" />
      <rect x="20" y="10" width="10" height="10" fill="#0a6cff" />
      <rect x="0" y="20" width="10" height="10" fill="#00daf2" />
      <rect x="10" y="20" width="10" height="10" fill="#0a6cff" />
    </svg>
  );
}

/**
 * The unified WorkSuite auth frame (F6, worksuite-cloud docs/UNIFIED-AUTH-AUDIT.md) from the auth kit copied into
 * src/auth-kit: the navy brand panel from lg up, the kit card and the legal footer. Shared by /login and /login/link.
 * The theme is AI Studio's own (lib/theme: `aistudio.theme`, `.dark`); while the frame is up it also sets `data-theme`
 * on <html>, which is what the kit's tokens read, so the page and the toggle never disagree.
 */
export function AuthFrame({ title, sub, children, footer }: { title: string; sub?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const { theme, setTheme } = useTheme();
  const [host, setHost] = useState<string | undefined>(undefined);
  useEffect(() => setHost(window.location.host), []);
  const dark = theme === 'dark' || (theme === 'system' && systemDark());
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    return () => { delete root.dataset.theme; };
  }, [dark]);
  return (
    <div className="ws-auth flex min-h-[100dvh] flex-col">
      <div className="flex flex-1">
        <div className="hidden w-[46%] max-w-[700px] shrink-0 lg:flex">
          <AuthBrandPanel copy={{ ...PANEL, host }} homeHref="/" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col px-4 py-4 sm:px-8 sm:py-6">
          <header className="flex h-10 shrink-0 items-center justify-between gap-3">
            <a href="/" aria-label="AI Studio home" className="rounded-md lg:invisible"><WorkSuiteLogo /></a>
            <button
              type="button"
              onClick={() => setTheme(dark ? 'light' : 'dark')}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="grid size-9 place-items-center rounded-[10px] border border-[var(--p-line)] bg-[var(--p-surface)] text-[var(--p-text)] transition-colors hover:bg-[var(--p-raised)]"
            >
              <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {dark ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></> : <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />}
              </svg>
            </button>
          </header>
          <main className="mx-auto flex w-full max-w-[468px] flex-1 flex-col">
            <div className="flex flex-1 flex-col pb-8 pt-6 sm:pb-[8vh] sm:pt-[5vh]">
              <div className="my-auto w-full">
                <AuthCard>
                  <AuthTitle sub={sub}>{title}</AuthTitle>
                  <div className="flex flex-col gap-4">{children}</div>
                </AuthCard>
                {footer && <div className="mt-6 text-center text-[13.5px] sm:px-9">{footer}</div>}
              </div>
            </div>
            <AuthFooter links={DEFAULT_LEGAL} />
          </main>
        </div>
      </div>
    </div>
  );
}
