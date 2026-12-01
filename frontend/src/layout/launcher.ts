import { RECOMMENDED_GROUPS, RECOMMENDED_GROUP_ORDER, fetchLauncherApps as fetchShared, parseLauncherFeed, type ShellApp } from '@worksuite/admin-shell';

/**
 * The WorkSuite Cloud 9-dot launcher, read with @worksuite/admin-shell 0.1.7's shared reader (feed URL, parser and the
 * 12-tile fallback are the same in every WorkSuite admin). Sections as decided on 2026-12-01 (D2: Staff tools /
 * Products); a `group` sent by the feed wins.
 */
export const CURRENT_APP = 'aistudio';
export const LAUNCHER_GROUPS = RECOMMENDED_GROUP_ORDER;
const OPTIONS = { selfId: CURRENT_APP, groups: RECOMMENDED_GROUPS };

/** The built-in tiles, grouped: shown before and without the feed. */
export const FALLBACK_APPS: ShellApp[] = parseLauncherFeed(null, OPTIONS);

export function fetchLauncherApps(fetcher?: typeof fetch): Promise<ShellApp[]> {
  return fetchShared({ ...OPTIONS, ...(fetcher ? { fetcher } : {}) });
}

/** Staff = AI Studio admins. */
export const isStaff = (role?: string) => role === 'super_admin' || role === 'admin';
