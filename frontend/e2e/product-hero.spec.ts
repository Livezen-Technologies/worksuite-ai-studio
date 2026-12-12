import { test, expect, type Page } from '@playwright/test';
import { guest } from './site-mock';

/*
 * The one WorkSuite product hero (Worksuite-UI 0.8.0, @worksuite/shell hero.css .ws-hero; owner 2026-12-11: every
 * product site's hero has the same height, heading size, body text size and button size, the WorkSuite Cloud home
 * hero being the reference). THE SAME FILE IN EVERY SITE REPO: only HERO_PAGES differs. Each page is measured at
 * 375 / 768 / 1440 / 1920 px (900 px tall window) against the kit's PRODUCT_HERO_SPEC within ±2 px.
 */
const SPEC = {
  heightAt: { 375: 1107, 768: 1148, 1440: 668, 1920: 668 } as Record<number, number>,
  titleSizeAt: { 375: 38, 768: 48, 1440: 56.88, 1920: 64 } as Record<number, number>,
  leadSizeAt: { 375: 18, 768: 22, 1440: 22, 1920: 22 } as Record<number, number>,
  buttonHeight: 58,
  tolerance: 2,
};

/** This site's pages with the hero. height 'desktop': the page keeps its own stacked layout below 1024 px (sizes still checked there). */
const HERO_PAGES: { path: string; height?: 'all' | 'desktop' }[] = [{ path: '/', height: 'all' }];

async function measure(page: Page) {
  return page.evaluate(() => {
    const h1 = document.querySelector('h1.ws-hero__title') as HTMLElement | null;
    if (!h1) return null;
    const hero = (h1.closest('.ws-hero, .ws-hero-band, section') ?? h1.parentElement) as HTMLElement;
    const band = (h1.closest('.ws-hero') ?? h1.closest('section') ?? hero) as HTMLElement;
    const lead = band.querySelector('.ws-hero__lead') as HTMLElement | null;
    const btn = band.querySelector('.ws-hero__primary') as HTMLElement | null;
    const px = (el: Element | null) => (el ? parseFloat(getComputedStyle(el).fontSize) : NaN);
    return {
      height: band.getBoundingClientRect().height,
      title: px(h1),
      lead: px(lead),
      button: btn ? btn.getBoundingClientRect().height : NaN,
    };
  });
}

// Window sizes are set per test, so one project is enough: the first desktop one.
// eslint-disable-next-line no-empty-pattern -- the kit spec file, kept identical across sites
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== info.config.projects.find((p) => !p.use?.isMobile)?.name, 'checked in the first desktop project');
});

for (const { path, height = 'all' } of HERO_PAGES) {
  for (const width of [375, 768, 1440, 1920]) {
    test(`product hero spec: ${path} at ${width}px`, async ({ page }) => {
      await guest(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      // A single-page app: the hero renders after the page's chunk loads.
      await page.locator('h1.ws-hero__title').waitFor();
      await page.evaluate(() => document.fonts.ready);
      const m = await measure(page);
      expect(m, 'the page has an h1.ws-hero__title').not.toBeNull();
      const near = (got: number, want: number, what: string) => expect(Math.abs(got - want), `${what}: ${got} vs ${want}`).toBeLessThanOrEqual(SPEC.tolerance);
      near(m!.title, SPEC.titleSizeAt[width]!, 'h1 font-size');
      near(m!.lead, SPEC.leadSizeAt[width]!, 'lead font-size');
      near(m!.button, SPEC.buttonHeight, 'button height');
      if (height === 'all' || width >= 1024) near(m!.height, SPEC.heightAt[width]!, 'hero height');
    });
  }
}
