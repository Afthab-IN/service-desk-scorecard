import { defineConfig } from '@playwright/test';

/** Captures the README screenshots at 1440x900. Run after `pnpm build`. */
export default defineConfig({
  testDir: 'e2e',
  testMatch: /screenshots\.ts/,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5401',
    channel: 'chrome',
    headless: true,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'America/New_York',
    locale: 'en-US',
    deviceScaleFactor: 1,
  },
  webServer: {
    command: 'pnpm preview',
    url: 'http://localhost:5401',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
