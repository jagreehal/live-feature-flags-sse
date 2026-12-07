import { authFile, expect, openClientScreen, snapshotLine, test } from './fixtures.ts';

// This file owns acme: no other test changes acme's flags.
test.describe('a flag change reaches an open client screen', () => {
  test('without a reload, with a new snapshot version', async ({ browser }) => {
    const client = await (await browser.newContext({ storageState: authFile('acme') })).newPage();
    const admin = await (await browser.newContext({ storageState: authFile('admin') })).newPage();

    await openClientScreen(client);
    const before = await snapshotLine(client).textContent();
    // Survives only if the page is never reloaded.
    await client.evaluate(() => Object.assign(window, { neverReloaded: true }));

    await admin.goto('/admin');
    // Wait for hydration: a click before React attaches its handlers does nothing.
    await admin.waitForLoadState('networkidle');
    const fx = admin.getByRole('checkbox', { name: 'fx-transfers for acme' });
    const wasOn = await fx.isChecked();
    const card = client.getByRole('region', { name: 'FX transfers' });

    try {
      await fx.click();
      await expect(fx).toBeChecked({ checked: !wasOn });

      // The event, then the redrawn card, then a snapshot that is not the one the page loaded with.
      await expect(client.getByRole('status')).toContainText(`fx-transfers ${wasOn ? 'off' : 'on'}`);
      await expect(card).toContainText(wasOn ? 'Not on your plan.' : 'Send money in another currency');
      await expect(snapshotLine(client)).not.toHaveText(before ?? '');
      expect(await client.evaluate(() => 'neverReloaded' in window)).toBe(true);
    } finally {
      // Put acme back, and see it land, so a rerun against the same server starts from the same place.
      await fx.click();
      await expect(fx).toBeChecked({ checked: wasOn });
      await expect(card).toContainText(wasOn ? 'Send money in another currency' : 'Not on your plan.');
    }
  });

  test('a flush makes the open screen read again', async ({ browser }) => {
    const client = await (await browser.newContext({ storageState: authFile('acme') })).newPage();
    const admin = await (await browser.newContext({ storageState: authFile('admin') })).newPage();

    await openClientScreen(client);
    await admin.goto('/admin');
    // Wait for hydration: a click before React attaches its handlers does nothing.
    await admin.waitForLoadState('networkidle');
    const acme = admin.getByRole('row', { name: /^acme/ });

    await expect(acme.getByRole('cell').nth(3)).toHaveText(/^v\d+, read /);

    const filled = await acme.getByRole('cell').nth(3).textContent();

    await acme.getByRole('button', { name: 'Flush' }).click();
    // The cache is empty only until the open screen refetches, which it does at once: too brief to assert on.
    await expect(client.getByRole('status')).toContainText('flushed by admin');

    // The open screen refetched on the flush, which filled the cache again with a later read. The refetch is the
    // client's, so there's no request on this page to wait for: refresh until it shows.
    await expect(async () => {
      await admin.getByRole('button', { name: 'Refresh' }).click();
      await expect(acme.getByRole('cell').nth(3)).toHaveText(/^v\d+, read /, { timeout: 1000 });
      await expect(acme.getByRole('cell').nth(3)).not.toHaveText(filled ?? '', { timeout: 1000 });
    }).toPass();
  });
});
