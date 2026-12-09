import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end: the built app (`vite preview` of public/app, so build first) with AI Studio's API and every other host
 * answered by page.route, on phone (412x915), tablet (834) and desktop (1440). Port 4391 is AI Studio's own, so the
 * gate can run beside other apps' gates on the shared dev server.
 */
const PORT = Number(process.env.E2E_PORT ?? 4391);

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  reporter: [['list']],
  workers: 2,
  timeout: 60_000,
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'off' },
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/login`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 412, height: 915 } } },
    { name: 'tablet', use: { viewport: { width: 834, height: 1112 } } },
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
  ],
});
