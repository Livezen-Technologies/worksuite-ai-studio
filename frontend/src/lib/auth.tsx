import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { markSignedOut } from './wscAuto';
import { api, refreshAccess, setSessionExpiredHandler, tokens } from './api';
import { getPasskey, type RequestOptionsJSON } from './webauthn';

export interface User {
  id: number;
  name: string;
  email: string;
  role?: string;
  role_name?: string;
  permissions?: string[];
  avatar?: string | null;
  [k: string]: unknown;
}

/** What /auth/login, /auth/mfa, /auth/passkey… answer once sign-in is complete. */
/** The web app gets only `user` (the session is in HttpOnly cookies); API clients also get the tokens. */
export interface Session { user: User; access_token?: string; refresh_token?: string; recovery_codes?: string[] }

/** A password sign-in either finishes, or needs a 2FA code, or (2FA enforced) needs an authenticator set up first. */
export type SignInResult =
  | { step: 'done' }
  | { step: 'mfa'; mfaToken: string }
  | { step: 'mfa_setup'; mfaToken: string };

interface AuthState {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signInWithPasskey: () => Promise<void>;
  /** Store a session returned by a later sign-in step (2FA code, enforced setup). */
  completeSession: (s: Session) => void;
  signOut: () => void;
  /** After "Sign in with WorkSuite Cloud": the server set the refresh cookie; turn it into a session. */
  restoreSession: () => Promise<void>;
  can: (permission: string) => boolean;
  refreshProfile: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(Boolean(tokens.access || tokens.hasSession));

  const signOut = useCallback(() => {
    markSignedOut(); // an explicit sign-out: don't auto sign in with WorkSuite Cloud again until a manual sign-in
    if (tokens.access) api('/auth/logout', { method: 'POST' }).catch(() => {});
    tokens.clear();
    setUser(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const d = await api<{ user: User }>('/auth/profile');
    setUser(d.user);
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => { tokens.clear(); setUser(null); });
    // Nothing stored and never signed in here: straight to login, no loading flash.
    if (!tokens.access && !tokens.hasSession) return;
    // A returning user may hold only the HttpOnly refresh cookie: restore the access token first.
    (async () => {
      if (!tokens.access && !(await refreshAccess())) throw new Error('no session');
      await refreshProfile();
    })().catch(() => tokens.clear()).finally(() => setLoading(false));
  }, [refreshProfile]);

  const completeSession = useCallback((s: Session) => {
    // The session is in HttpOnly cookies the server set; page script keeps no token.
    tokens.set(true);
    setUser(s.user);
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<SignInResult> => {
    const d = await api<Session & { mfa_required?: boolean; mfa_setup_required?: boolean; mfa_token?: string }>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    if (d.mfa_required && d.mfa_token) return { step: 'mfa', mfaToken: d.mfa_token };
    if (d.mfa_setup_required && d.mfa_token) return { step: 'mfa_setup', mfaToken: d.mfa_token };
    completeSession(d);
    return { step: 'done' };
  }, [completeSession]);

  const restoreSession = useCallback(async () => {
    tokens.clear();
    if (!(await refreshAccess())) throw new Error('WorkSuite Cloud sign-in could not be completed. Please try again.');
    await refreshProfile();
  }, [refreshProfile]);

  const signInWithPasskey = useCallback(async () => {
    const { options, challenge_token } = await api<{ options: RequestOptionsJSON; challenge_token: string }>('/auth/passkey/options', { method: 'POST', body: {} });
    const credential = await getPasskey(options);
    completeSession(await api<Session>('/auth/passkey', { method: 'POST', body: { challenge_token, credential } }));
  }, [completeSession]);

  const can = useCallback(
    (p: string) => {
      if (!user) return false;
      if (user.role === 'super_admin' || user.role === 'admin') return true;
      const perms = user.permissions ?? [];
      if (perms.includes(p)) return true;
      // The engine API falls back to models.* for roles created before engine.* existed (EngineController::guard).
      if (p === 'engine.view') return perms.includes('models.view');
      if (p === 'engine.manage') return perms.includes('models.manage');
      return false;
    },
    [user],
  );

  const value = useMemo(
    () => ({ user, loading, signIn, signInWithPasskey, completeSession, signOut, restoreSession, can, refreshProfile }),
    [user, loading, signIn, signInWithPasskey, completeSession, signOut, restoreSession, can, refreshProfile],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
