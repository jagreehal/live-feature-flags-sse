import { authFile, expect, test } from './fixtures.ts';

test.use({ storageState: authFile('admin') });

test('the lifecycle diagram renders after navigating back to the admin page', async ({ page }) => {
  await page.goto('/admin');
  await page.waitForLoadState('networkidle');
  await page.getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Admin' }).click();

  await expect(page.getByText('Start. Press next to send the first event.')).toBeVisible();
  await expect(page.getByText(/is not a function/)).toHaveCount(0);
});
