import { defineConfig } from '@playwright/test';
import process from 'node:process';

const url = 'http://localhost:4191';
export default defineConfig({
  testDir: 'test',
  fullyParallel: true,
  workers: 3,
  timeout: 30_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0, // shared machines draw slowly now and then
  use: { baseURL: url, headless: true },
  webServer: { command: 'node demo/serve.mjs 4191', url: `${url}/test/page.html`, reuseExistingServer: false },
  projects: [
    // Set CHROMIUM_PATH to use a Chromium that is already installed, instead of the one from `npx playwright install`.
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: { executablePath: process.env.CHROMIUM_PATH } } },
    { name: 'touch', use: { browserName: 'chromium', hasTouch: true, isMobile: true, viewport: { width: 1280, height: 720 }, launchOptions: { executablePath: process.env.CHROMIUM_PATH } } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
});
