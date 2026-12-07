import { test as base, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export const authFile = (who: 'acme' | 'globex' | 'admin'): string => `playwright/.auth/${who}.json`;

/** Page errors and console errors (React reports hydration mismatches there) fail the test. */
export const test = base.extend<{ pageErrors: undefined }>({
  pageErrors: [
    async ({ page }, use, testInfo) => {
      const errors: Array<string> = [];
      const console: Array<string> = [];

      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') {
          console.push(message.text());
        }
      });
      await use(undefined);

      if (console.length > 0) {
        await testInfo.attach('console-errors', { body: console.join('\n'), contentType: 'text/plain' });
      }

      expect(errors, 'page errors').toEqual([]);
      expect(console, 'console errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The client screen, once its change stream is open: before that, a change could land unheard. */
export async function openClientScreen(page: Page): Promise<void> {
  await page.goto('/app');
  await expect(page.locator('main')).toHaveAttribute('data-live', 'connected');
}

/** "v3" from "Snapshot v3, read at ...". */
export const snapshotLine = (page: Page): Locator => page.getByText(/^Snapshot \S+, read at/);
