import { defineConfig } from '@playwright/test';

// SITE tests a copy that is already running, such as `wrangler dev`.
const site = process.env.SITE;
const port = 8107;

export default defineConfig({
  testDir: 'e2e',
  outputDir: '.e2e',
  fullyParallel: true,
  workers: 3,
  reporter: 'list',
  use: {
    baseURL: site ?? `http://localhost:${port}`,
    // Set where the browser is installed somewhere unusual.
    ...(process.env.CHROMIUM && { launchOptions: { executablePath: process.env.CHROMIUM } }),
    permissions: ['clipboard-read', 'clipboard-write'],
  },
  projects: [
    { name: 'laptop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: true } },
  ],
  ...(!site && {
    webServer: { command: 'node server/node.ts', url: `http://localhost:${port}/v1/health`, env: { PORT: String(port), DATABASE: ':memory:' } },
  }),
});
