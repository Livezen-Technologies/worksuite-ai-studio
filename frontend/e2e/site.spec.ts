import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { guest } from './site-mock';

/**
 * The public pages on the shared WorkSuite site shell (WorkSuite UI 0.11.0): the shared header with AI Studio current in
 * the Products menu, the shared footer, one h1, full width with no sideways scroll, axe WCAG 2.1 AA in light and dark,
 * no page errors, and no WorkSuite host other than the build's cloud domain. With SHOTS_DIR set, a full-page screenshot
 * of the landing is written per project and theme.
 */
const DOMAIN = (process.env.NEXT_PUBLIC_CLOUD_DOMAIN || 'worksuitecloud.com').trim();
const PAGES = ['/', '/ai-model-training', '/pricing', '/company', '/blog'];

for (const theme of ['light', 'dark'] as const) {
  for (const path of PAGES) {
    test(`${path} (${theme}): shared shell, one h1, no sideways scroll, axe, no page errors`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await guest(page, theme);
      await page.goto(path);
      const shell = page.locator('[data-site-shell][data-product="aistudio"]');
      await expect(shell).toBeVisible();
      await expect(shell.locator('header').first()).toBeVisible();
      await expect(page.locator('footer').last()).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, 'no horizontal scroll').toBeLessThanOrEqual(0);
      const axe = await new AxeBuilder({ page }).include('[data-site-shell]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
      expect(errors.filter((e) => !/Failed to load resource|net::ERR|status of 40[14]/i.test(e))).toEqual([]);
      if (process.env.SHOTS_DIR && path === '/') {
        mkdirSync(process.env.SHOTS_DIR, { recursive: true });
        await page.screenshot({ path: join(process.env.SHOTS_DIR, `home-${info.project.name}-${theme}.png`), fullPage: true });
      }
    });
  }
}

test('no hard-coded domain: every WorkSuite link is on the build cloud domain', async ({ page }) => {
  await guest(page);
  await page.goto('/');
  await expect(page.locator('h1.ws-hero__title')).toBeVisible();
  const hrefs = await page.$$eval('a[href^="http"]', (as) => as.map((a) => (a as HTMLAnchorElement).href));
  expect(hrefs.length).toBeGreaterThan(0);
  const worksuite = hrefs.filter((h) => /worksuite|livezen/i.test(new URL(h).hostname));
  const off = worksuite.filter((h) => { const n = new URL(h).hostname; return n !== DOMAIN && !n.endsWith(`.${DOMAIN}`); });
  expect(off).toEqual([]);
});

test('the Products menu marks AI Studio as the current product', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the bar shows the phone menu below lg');
  await guest(page);
  await page.goto('/');
  const button = page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Products' });
  test.skip(!(await button.isVisible()), 'the bar collapses to the phone menu at this width');
  await button.click();
  await expect(page.locator('[aria-current="page"]', { hasText: 'AI Studio' }).first()).toBeVisible();
});

test('hero actions: Get Started goes to the portal sign-up, Request a Demo to the demo form', async ({ page }) => {
  await guest(page);
  await page.goto('/');
  await expect(page.locator('a.ws-hero__primary')).toHaveAttribute('href', new RegExp(`^https://portal\\.${DOMAIN.replace(/\./g, '\\.')}/account/start/\\?.*from=aistudio`));
  await expect(page.locator('a.ws-hero__link').first()).toHaveAttribute('href', new RegExp(`^https://${DOMAIN.replace(/\./g, '\\.')}/contact/\\?kind=demo&product=aistudio`));
});

test('/login still renders the sign-in page outside the site shell', async ({ page }) => {
  await guest(page);
  await page.goto('/login');
  await expect(page.locator('.ws-auth')).toBeVisible();
  await expect(page.locator('[data-site-shell]')).toHaveCount(0);
});
