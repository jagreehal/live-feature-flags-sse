import { AxeBuilder } from '@axe-core/playwright';
import { authFile, expect, openClientScreen, test } from './fixtures.ts';

test.describe('accessibility', () => {
  test('sign-in page', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });

  test('client screen', async ({ browser }) => {
    const page = await (await browser.newContext({ storageState: authFile('globex') })).newPage();

    await openClientScreen(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });

  test('admin page, without the third-party chart', async ({ browser }) => {
    const page = await (await browser.newContext({ storageState: authFile('admin') })).newPage();

    await page.goto('/admin');
    await expect(page.getByRole('table')).toBeVisible();
    expect((await new AxeBuilder({ page }).exclude('auto-visualizer').analyze()).violations).toEqual([]);
  });
});
