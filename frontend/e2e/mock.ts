import type { Page } from '@playwright/test';

export const STAFF = { id: 1, name: 'Ada Admin', email: 'ada@example.com', role: 'super_admin', role_name: 'Super admin', permissions: [] };
export const CUSTOMER = { id: 2, name: 'Cara Customer', email: 'cara@example.com', role: 'customer', role_name: 'Customer', permissions: ['portal.use', 'chat.use'] };

/** A staff feed with staff-only tiles: customers must never see them. */
export const STAFF_FEED = {
  apps: [
    { id: 'smtp-manager', name: 'SMTP Manager', url: 'https://smtp-admin.worksuitecloud.com/', group: 'Staff tools' },
    { id: 'licenses', name: 'License Manager', url: 'https://licenses.worksuitecloud.com/', group: 'Staff tools' },
  ],
};

const EMPTY = { rows: [], total: 0, page: 1, per_page: 20, allocations: [], jobs: [], nodes: [], counts: { datasets: 0, jobs: 0, running: 0 }, unread: 0 };

/**
 * Signs `user` in (the non-secret "was signed in" hint; the session itself is HttpOnly cookies the fake API stands in for) and answers the AI Studio API and every other
 * host with page.route: /api/auth/profile names the person, other API calls get empty lists, the staff feed answers
 * STAFF_FEED, and anything else (fonts, OneAuth) 404s.
 */
export async function setup(page: Page, user: Record<string, unknown> = STAFF, theme: 'light' | 'dark' = 'light', wscConfig: { enabled: boolean; policy?: string } | null = null) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    if (route.request().url().startsWith('https://account.worksuitecloud.com/launcher/v1/apps')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(STAFF_FEED) });
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
  await page.route(/\/api\//, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (wscConfig && path === '/api/auth/wsc/config') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success', data: wscConfig }) });
    if (wscConfig && (path === '/api/auth/refresh' || path === '/api/auth/profile')) return route.fulfill({ status: 401, contentType: 'application/json', body: '{"status":"error","message":"no session"}' });
    const data = path === '/api/auth/profile' ? { user } : EMPTY;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success', data }) });
  });
  await page.addInitScript(([t]) => {
    try {
      localStorage.setItem('aistudio.session', '1');
      localStorage.setItem('ws-theme', t);
    } catch {
      /* private mode */
    }
  }, [theme]);
}
