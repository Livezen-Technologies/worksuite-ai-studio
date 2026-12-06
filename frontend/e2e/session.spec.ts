import { expect, test } from '@playwright/test';
import { STAFF, setup } from './mock';

/** SSO-ONEAUTH: the session is HttpOnly cookies; no JWT in localStorage or sessionStorage; the switch shapes /login. */
test.describe('session storage and sign-in switch', () => {
  test('signed in: no token in localStorage or sessionStorage', async ({ page }) => {
    await setup(page, STAFF);
    await page.goto('/servers');
    await expect(page.locator('header').first()).toBeVisible();
    const stored = await page.evaluate(() => {
      const all: Record<string, string> = {};
      for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) { const k = s.key(i) as string; all[k] = s.getItem(k) ?? ''; }
      return all;
    });
    expect(Object.keys(stored).filter((k) => /access|refresh|token|jwt/i.test(k))).toEqual([]);
    expect(Object.values(stored).filter((v) => /^ey[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./.test(v))).toEqual([]);
  });

  test('calls carry X-AIStudio-Web and no Authorization header', async ({ page }) => {
    await setup(page, STAFF);
    const req = page.waitForRequest((r) => r.url().includes('/api/auth/profile'));
    await page.goto('/servers');
    const h = (await req).headers();
    expect(h['x-aistudio-web']).toBe('1');
    expect(h.authorization).toBeUndefined();
  });

  test('WSC_SSO_POLICY=oneauth_required: WorkSuite ID leads; the password form is only the emergency path', async ({ page }) => {
    await setup(page, STAFF, 'light', { enabled: true, policy: 'oneauth_required' });
    await page.addInitScript(() => { try { localStorage.removeItem('aistudio.session'); } catch { /* private mode */ } });
    await page.goto('/login?signed_out=1');
    await expect(page.getByLabel('Password')).toHaveCount(0);
    await page.getByRole('button', { name: 'Emergency administrator sign-in' }).click();
    await expect(page.getByText(/break-glass administrators only/)).toBeVisible();
    await expect(page.getByRole('button', { name: /passkey/i })).toHaveCount(0);
  });
});
