import { expect, test } from '@playwright/test';
import { STAFF, setup } from './mock';

/** PR screenshots (run with SHOTS=1): desktop 1440 and phone with the drawer open. Not part of the gate. */
test.skip(!process.env.SHOTS, 'screenshots only when SHOTS=1');

test('screenshot', async ({ page }, info) => {
  await setup(page, STAFF);
  await page.goto('/servers');
  await expect(page.locator('header').first()).toBeVisible();
  const dir = '../docs/screenshots/worksuite-ui-0.3.0';
  if (info.project.name === 'desktop') await page.screenshot({ path: `${dir}/desktop-1440.png` });
  if (info.project.name === 'phone') {
    await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await expect(page.getByRole('link', { name: 'Servers', exact: true }).filter({ visible: true }).first()).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/phone-412-drawer.png` });
  }
});
