// SPEC 7.2 v2.0 offline flows (SPEC 4.6) against the Auth and Firestore emulators: Playwright's
// offline mode cuts the page off from the emulators as from a real server.
import { expect, test, type Page } from '@playwright/test';
import { ru } from '../../../src/i18n/ru.ts';
import { clickDay, SEED_YEAR, showYear } from '../helpers.ts';
import {
  ALICE,
  allow,
  EVE,
  expectSaved,
  readDoc,
  resetEmulators,
  signInAs,
  useAccount,
} from './helpers.ts';

const banner = (page: Page) => page.getByTestId('offline-banner');
const list = (page: Page) => page.getByTestId('event-list');

test.beforeEach(async () => {
  await resetEmulators();
});

test('network off: banner and read-only, PDF works; back on: pending changes are saved', async ({
  page,
}) => {
  await signInAs(page, ALICE);
  await showYear(page, SEED_YEAR);
  // The PDF code is a lazy chunk; the service worker is blocked here, so load it while online.
  const first = page.waitForEvent('download');
  await page.getByRole('button', { name: ru.pdf.download }).click();
  await first;

  // A change still waiting for autosave when the connection drops.
  await clickDay(page, `${String(SEED_YEAR)}-03-17`);
  await page.getByTestId('event-dialog').getByRole('button', { name: ru.common.delete }).click();
  await page.context().setOffline(true);
  await expect(banner(page)).toHaveText(ru.offline);
  await expect(page.getByRole('button', { name: ru.editing.newEvent })).toBeDisabled();
  await expect(page.getByRole('button', { name: ru.editing.catalogue })).toBeDisabled();
  await expect(page.getByRole('button', { name: ru.editing.undo })).toBeDisabled();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: ru.pdf.download }).click();
  expect((await downloading).suggestedFilename()).toMatch(/\.pdf$/);
  expect((await readDoc('data/main'))?.revision).toBe(1);

  await page.context().setOffline(false);
  await expect(banner(page)).toHaveCount(0, { timeout: 20_000 });
  await expectSaved(page);
  expect((await readDoc('data/main'))?.revision).toBe(2);
  await page.reload();
  await showYear(page, SEED_YEAR);
  await expect(list(page)).not.toContainText('ТрансРоссия');
});

test.describe('start-up without a connection', () => {
  // The app itself comes from the service worker's cache, as on the secretary's PC.
  test.use({ serviceWorkers: 'allow' });

  /** Waits until the service worker controls the page, so a reload works offline. */
  async function controlledBySw(page: Page): Promise<void> {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);
  }

  test('with cached data: opens it read-only with the banner', async ({ page }) => {
    await signInAs(page, ALICE);
    await controlledBySw(page);
    await expect(page.getByTestId('calendar-preview')).toBeVisible({ timeout: 20_000 });
    await page.context().setOffline(true);
    await page.reload();
    await expect(page.getByTestId('calendar-preview')).toBeVisible({ timeout: 20_000 });
    await expect(banner(page)).toBeVisible();
    await showYear(page, SEED_YEAR);
    await expect(list(page)).toContainText('ТрансРоссия');
    await expect(page.getByRole('button', { name: ru.editing.newEvent })).toBeDisabled();
  });

  test('with no cached data: «Нет связи с сервером» and «Повторить»', async ({ page }) => {
    // Signed in, but nothing was ever read: the account was not allowed yet.
    await useAccount(page, EVE);
    await page.goto('./');
    await page.getByRole('button', { name: ru.login.signIn }).click();
    await expect(page.getByTestId('no-access')).toBeVisible({ timeout: 20_000 });
    await controlledBySw(page);
    await expect(page.getByTestId('no-access')).toBeVisible({ timeout: 20_000 });
    await allow(EVE);
    await page.context().setOffline(true);
    await page.reload();
    const screen = page.getByTestId('startup-error');
    await expect(screen).toContainText(ru.startup.reasons.offline, { timeout: 20_000 });
    await page.context().setOffline(false);
    await screen.getByRole('button', { name: ru.startup.retry }).click();
    await expect(page.getByTestId('calendar-preview')).toBeVisible({ timeout: 20_000 });
  });
});
