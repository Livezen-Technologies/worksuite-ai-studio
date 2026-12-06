import type { SessionRegistrySource } from '@worksuite/react';
import { CUSTOMER_FALLBACK_APPS } from './customerFallback';

/**
 * Launcher: managed in Cloud Admin (Launcher apps); this app only displays it and defines no tiles.
 * Staff (AI Studio admins) read the anonymous WorkSuite Account staff feed, without credentials.
 */
export const CURRENT_APP = 'aistudio';
export const STAFF_FEED = 'https://account.worksuitecloud.com/launcher/v1/apps';

/** Staff = AI Studio admins. */
export const isStaff = (role?: string) => role === 'super_admin' || role === 'admin';

/** Where the launcher's tiles come from: the staff feed, or (temporary, see customerFallback.ts) the customer list. */
export function registryFor(role?: string): SessionRegistrySource {
  return isStaff(role) ? { url: STAFF_FEED } : CUSTOMER_FALLBACK_APPS;
}

/** The staff feed is anonymous: no cookies are sent to account.worksuitecloud.com. */
export const anonymousFetch = ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, credentials: 'omit' })) as typeof fetch;
