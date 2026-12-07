import { expect, test as setup } from '@playwright/test';
import { authFile } from './fixtures.ts';

for (const who of ['acme', 'globex', 'admin'] as const) {
  setup(`sign in as ${who}`, async ({ page }) => {
    await page.goto('/');
    // Wait for hydration: the buttons do nothing until React has attached its handlers.
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: who, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: who === 'admin' ? 'Admin' : who })).toBeVisible();
    await page.context().storageState({ path: authFile(who) });
  });
}
