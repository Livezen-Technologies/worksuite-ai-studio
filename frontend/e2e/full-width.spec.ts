import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { CUSTOMER, STAFF, setup } from './mock';

/**
 * WorkSuite UI 0.7.7 (owner 2026-12-10): every dashboard full width and responsive. The admin and the customer
 * console fill the window beside the rail at every width (no content max width), the padding is 16 / 24 / 32 px, the
 * page never scrolls sideways, and axe passes, in light and dark. Screenshots go to the test's output folder.
 */
const widths = [375, 412, 768, 834, 1280, 1440, 1920, 2560];
const padFor = (w: number) => (w >= 1920 ? 32 : w >= 640 ? 24 : 16);

test.describe('full width', () => {
  // eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures argument destructured
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop', 'one project sets every viewport itself'));
  for (const [who, user, path] of [['admin', STAFF, '/'], ['console', CUSTOMER, '/portal']] as const) {
    for (const mode of ['light', 'dark'] as const) {
      test(`${who} ${path} fills the window at every width (${mode})`, async ({ page }) => {
        await setup(page, user, mode);
        await page.emulateMedia({ colorScheme: mode }); // AI Studio's theme follows the system by default
        for (const w of widths) {
          await page.setViewportSize({ width: w, height: 900 });
          await page.goto(path);
          await expect(page.locator('#main')).toBeVisible();
          await expect(page.locator('header[data-site-header][data-kind="app"]')).toBeVisible();
          await page.waitForLoadState('networkidle');
          await expect(page.locator('#main .animate-spin')).toHaveCount(0);
          const m = await page.evaluate(() => {
            const main = document.getElementById('main')!;
            const nav = document.querySelector<HTMLElement>('aside[data-shell=nav]');
            return {
              doc: document.documentElement.scrollWidth,
              view: document.documentElement.clientWidth,
              main: main.getBoundingClientRect().width,
              nav: nav && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect().width : 0,
              pad: parseFloat(getComputedStyle(main).paddingInlineStart),
              width: main.dataset.width,
            };
          });
          expect(m.doc, `no sideways scroll at ${w}px`).toBeLessThanOrEqual(m.view);
          expect(m.width).toBe('full');
          expect(Math.abs(m.main + m.nav - m.view), `fills the width at ${w}px`).toBeLessThanOrEqual(2);
          expect(m.pad).toBe(padFor(w));
          await page.screenshot({ path: test.info().outputPath(`full-width-${who}-${w}-${mode}.png`) });
        }
        await page.setViewportSize({ width: 1920, height: 900 });
        await page.waitForLoadState('networkidle');
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
      });
    }
  }
});
