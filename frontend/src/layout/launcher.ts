import { RECOMMENDED_GROUPS, RECOMMENDED_GROUP_ORDER, knownApp, parseLauncherFeed, type ShellApp } from '@worksuite/admin-shell';
import { WEB_HEADER } from '../lib/api';

/**
 * The WorkSuite Cloud 9-dot launcher. Tiles come only from Cloud Admin (no hard-coded list): AI Studio's own API
 * (`GET /api/launcher/apps`) forwards the person's WorkSuite access token (RFC 9068 at+jwt, kept server-side) to
 * Cloud Admin `/api/v1/me/apps`. Signed in without WorkSuite ID, or any error: only AI Studio, under the heading
 * "WorkSuite apps unavailable".
 */
export const CURRENT_APP = 'aistudio';
export const UNAVAILABLE = 'WorkSuite apps unavailable';
export const LAUNCHER_GROUPS = [...RECOMMENDED_GROUP_ORDER, 'Your apps', 'More WorkSuite apps', UNAVAILABLE];
const OPTIONS = { selfId: CURRENT_APP, groups: RECOMMENDED_GROUPS };

function self(): ShellApp {
  const known = knownApp(CURRENT_APP);
  const url = typeof window !== 'undefined' ? `${window.location.origin}/` : (known?.url ?? '/');
  return { ...(known ?? { id: CURRENT_APP, name: 'AI Studio' }), id: CURRENT_APP, url };
}

/** Only AI Studio, with the unavailable notice as its section heading: shown before and without the feed. */
export const FALLBACK_APPS: ShellApp[] = [{ ...self(), group: UNAVAILABLE }];

export async function fetchLauncherApps(fetcher: typeof fetch = fetch): Promise<ShellApp[]> {
  try {
    const r = await fetcher('/api/launcher/apps', { credentials: 'same-origin', headers: { Accept: 'application/json', [WEB_HEADER]: '1' } });
    if (!r.ok) return FALLBACK_APPS;
    const data = (await r.json()) as { apps?: unknown };
    if (!Array.isArray(data?.apps) || data.apps.length === 0) return FALLBACK_APPS;
    return parseLauncherFeed(data, OPTIONS);
  } catch {
    return FALLBACK_APPS;
  }
}

/** Staff = AI Studio admins. */
export const isStaff = (role?: string) => role === 'super_admin' || role === 'admin';
