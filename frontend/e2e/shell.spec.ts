import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { CUSTOMER, STAFF, setup } from './mock';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Below 1024 px the rail and section menu are a drawer behind the menu button: open it until its links show. */
async function openMenu(page: Page, visibleLink: string) {
  if ((page.viewportSize()?.width ?? 1440) >= 1024) return;
  const target = page.getByRole('link', { name: visibleLink, exact: true }).filter({ visible: true });
  const toggle = page.getByRole('button', { name: 'Toggle sidebar' });
  await expect(async () => {
    if (!(await target.count())) await toggle.click();
    await expect(target.first()).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 10_000 });
}

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

const visibleLink = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).filter({ visible: true }).first();

test.describe('AI Studio on WorkSuite UI 0.3.0', () => {
  test('staff: the shell renders with the Admin badge, Settings at the rail foot, no billing card, no page scroll', async ({ page }) => {
    await setup(page, STAFF);
    await page.goto('/servers');
    await expect(page.locator('header').first()).toBeVisible();
    await expect(page.getByText('Admin', { exact: true }).first()).toBeVisible();
    await openMenu(page, 'Servers');
    await expect(page.locator('a[href="/settings"]').filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(/Manage plan|Upgrade/)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('navigation journey: Servers → Models → Settings', async ({ page }) => {
    await setup(page, STAFF);
    await page.goto('/servers');
    await openMenu(page, 'Servers');
    await visibleLink(page, 'Models').click();
    await expect(page).toHaveURL(/\/models$/);
    await openMenu(page, 'Models');
    await page.locator('a[href="/settings"]').filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/settings$/);
  });

  test('staff launcher reads the staff feed', async ({ page }) => {
    await setup(page, STAFF);
    await page.goto('/servers');
    await page.getByRole('button', { name: 'WorkSuite apps' }).click();
    await expect(page.getByText('License Manager').first()).toBeVisible();
  });

  test('customer: Console badge, no billing card, launcher shows SMTP and Domain and no staff tiles', async ({ page }) => {
    await setup(page, CUSTOMER);
    await page.goto('/portal');
    await expect(page.getByRole('heading', { name: /my workspace/i })).toBeVisible();
    await expect(page.getByText('Console', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/Manage plan|Upgrade/)).toHaveCount(0);
    await page.getByRole('button', { name: 'WorkSuite apps' }).click();
    await expect(page.getByText('SMTP', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Domain', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('License Manager')).toHaveCount(0);
    await expect(page.getByText('SMTP Manager')).toHaveCount(0);
  });

  for (const mode of ['light', 'dark', 'rtl'] as const) {
    test(`WCAG 2.2 AA (axe), ${mode}`, async ({ page }) => {
      await setup(page, STAFF, mode === 'dark' ? 'dark' : 'light');
      if (mode === 'dark') await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto('/servers');
      await expect(page.locator('header').first()).toBeVisible();
      if (mode === 'rtl') await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
      await openMenu(page, 'Servers');
      await axe(page);
    });
  }
});
