import { defineConfig, devices } from '@playwright/test';

const isCI = process.env['CI'] !== undefined;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: 0,
  expect: { timeout: 7500 },
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 10_000,
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /(live-flags|api)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
    },
    // These change flags and flush caches on the one server, whose state every test shares: one at a time, or two
    // runs of the same test flip the same client under each other.
    {
      name: 'stateful',
      testMatch: /(live-flags|api)\.spec\.ts/,
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
    },
    // Signs in once per role through the real sign-in page and saves the cookie (playwright-auth).
    { name: 'setup', testMatch: /.*\.setup\.ts/, use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: { command: 'pnpm dev', url: 'http://localhost:3000', reuseExistingServer: !isCI },
});
