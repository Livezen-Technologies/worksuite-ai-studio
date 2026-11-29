/**
 * SSO Phase C: customers "Continue with WorkSuite ID" (GET /api/auth/wsc/customer/config says whether it is on;
 * AISTUDIO_ONEAUTH_CUSTOMERS on the server). Staff keep "Sign in with WorkSuite Cloud" (wscAuto.ts, Login.tsx).
 */

/** Where "Continue with WorkSuite ID" starts (a full-page redirect through the API); signup opens "create a WorkSuite ID". */
export function customerStartUrl(from: string, signup = false): string {
  const q = new URLSearchParams();
  if (from && from !== '/' && from.startsWith('/') && !from.startsWith('//')) q.set('from', from);
  if (signup) q.set('signup', '1');
  const s = q.toString();
  return `/api/auth/wsc/customer/start${s ? `?${s}` : ''}`;
}

/** A neutral notice for the sign-in page: a link finished in another browser, or signed out at WorkSuite ID. */
export function loginNotice(params: URLSearchParams): string | null {
  if (params.get('wsc_linked') === '1') return 'Your WorkSuite ID is linked to your AI Studio account. Continue with WorkSuite ID to sign in.';
  if (params.get('signed_out') === '1') return 'You are signed out.';
  return null;
}
