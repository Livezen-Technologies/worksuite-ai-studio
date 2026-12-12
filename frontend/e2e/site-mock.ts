import type { Page } from '@playwright/test';

/**
 * A signed-out visitor on the public pages: no session hint, AI Studio's API says "no session" (401), and every other
 * host (the portal's session summary, the launcher feed, fonts) answers 404 so nothing leaves the test.
 */
export async function guest(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.route(/\/api\//, (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"status":"error","message":"no session"}' }));
  await page.addInitScript(([t]) => {
    try {
      localStorage.removeItem('aistudio.session');
      localStorage.setItem('ws-theme', t);
    } catch {
      /* private mode */
    }
  }, [theme]);
}
