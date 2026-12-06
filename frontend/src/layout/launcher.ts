import { appCatalog, type AppDefinition, type SessionRegistrySource } from '@worksuite/react';

/**
 * Launcher: managed in Cloud Admin (Launcher apps); this app only displays it and defines no other tiles.
 * Staff (AI Studio admins) read the anonymous WorkSuite Account staff feed, without credentials.
 * Customers would read `me/apps` with their OneAuth session token (at+jwt resolved by worksuite-cloud #201), but AI
 * Studio's session is its own JWT and it keeps no OneAuth token, so there is nothing to forward: the launcher shows
 * only AI Studio itself and the kit's "WorkSuite apps unavailable" state (roadmap AIS-launcher-me-apps).
 */
export const CURRENT_APP = 'aistudio';
export const STAFF_FEED = 'https://account.worksuitecloud.com/launcher/v1/apps';

/** Staff = AI Studio admins. */
export const isStaff = (role?: string) => role === 'super_admin' || role === 'admin';

/** AI Studio itself, the one tile shown when the registry is unavailable. */
export function selfApp(origin = typeof window === 'undefined' ? '' : window.location.origin): AppDefinition {
  const c = appCatalog[CURRENT_APP];
  return { id: CURRENT_APP, name: 'AI Studio', url: `${origin}/`, access: 'open', category: c?.category ?? 'business', ...(c ? { icon: c.icon, accent: c.accent } : {}) };
}

export class LauncherUnavailable extends Error {
  constructor() { super('WorkSuite apps unavailable: no OneAuth session token to read me/apps with'); }
}

/** Where the launcher's tiles come from: the staff feed, or (customers) nothing yet. */
export function registryFor(role?: string): SessionRegistrySource {
  return isStaff(role) ? { url: STAFF_FEED, fallbackApps: [selfApp()] } : () => Promise.reject(new LauncherUnavailable());
}

/** The staff feed is anonymous: no cookies are sent to account.worksuitecloud.com. */
export const anonymousFetch = ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, credentials: 'omit' })) as typeof fetch;
