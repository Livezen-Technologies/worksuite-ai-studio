import { expect, test } from '@playwright/test';
import { CUSTOMER, STAFF, setup } from './mock';

/**
 * Launcher: tiles only from Cloud Admin me/apps, read through AI Studio's own API (GET /api/launcher/apps, which holds
 * the at+jwt server-side). Without it (503 from the fake API) only AI Studio shows, under "WorkSuite apps unavailable".
 */
test.describe('launcher', () => {
  for (const [who, user] of [['staff', STAFF], ['customer', CUSTOMER]] as const) {
    test(`${who}: unavailable state shows only AI Studio`, async ({ page }) => {
      await setup(page, user);
      await page.route('**/api/launcher/apps', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ apps: [], error: 'WorkSuite apps unavailable' }) }));
      const asked = page.waitForRequest((r) => r.url().endsWith('/api/launcher/apps'));
      await page.goto(who === 'staff' ? '/servers' : '/portal');
      const req = await asked;
      expect(req.headers().authorization).toBeUndefined();
      await page.getByRole('button', { name: 'Apps' }).first().click();
      const heading = page.getByText('WorkSuite apps unavailable');
      await expect(heading).toBeVisible();
      // The launcher panel: the nearest ancestor of the heading that holds tiles (the header's brand link is outside).
      const panel = heading.locator('xpath=ancestor::*[.//a][1]');
      await expect(panel.getByRole('link', { name: /AI Studio/ })).toHaveCount(1);
      await expect(page.getByRole('link', { name: /SMTP Manager/ })).toHaveCount(0);
    });
  }

  test('tiles from me/apps (mapped by the API) are shown', async ({ page }) => {
    await setup(page, STAFF);
    await page.route('**/api/launcher/apps', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ apps: [{ id: 'crm', name: 'CRM', url: 'https://crm.worksuitecloud.com/', group: 'Your apps' }] }) }));
    await page.goto('/servers');
    await page.getByRole('button', { name: 'Apps' }).first().click();
    await expect(page.getByRole('link', { name: /CRM/ })).toBeVisible();
    await expect(page.getByText('WorkSuite apps unavailable')).toHaveCount(0);
  });
});
