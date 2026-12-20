// SPEC 7.2 v2.0 login flows against the Auth and Firestore emulators with the real security rules.
import { expect, test, type Page } from '@playwright/test';
import { ru } from '../../../src/i18n/ru.ts';
import { collectErrors, SEED_YEAR, showYear } from '../helpers.ts';
import {
  ALICE,
  BOB,
  EVE,
  expectSaved,
  newUser,
  openData,
  readDoc,
  resetEmulators,
  signInAs,
  useAccount,
} from './helpers.ts';

test.beforeEach(async () => {
  await resetEmulators();
});

/** Firestore records in this page's local cache (IndexedDB), SPEC 4.6. */
async function cachedDocuments(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases())
      .map((d) => d.name ?? '')
      .filter((name) => name.startsWith('firestore/'));
    let count = 0;
    for (const name of names) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(request.error ?? new Error('open failed'));
        };
      });
      const stores = [...db.objectStoreNames].filter((s) => s.startsWith('remoteDocuments'));
      for (const store of stores) {
        count += await new Promise<number>((resolve, reject) => {
          const request = db.transaction(store).objectStore(store).count();
          request.onsuccess = () => {
            resolve(request.result);
          };
          request.onerror = () => {
            reject(request.error ?? new Error('count failed'));
          };
        });
      }
      db.close();
    }
    return count;
  });
}

test('signs in through the Auth emulator’s Google popup', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('./');
  const popupOpens = page.waitForEvent('popup');
  await page.getByRole('button', { name: ru.login.signIn }).click();
  const popup = await popupOpens;
  await popup.waitForLoadState();
  // The emulator's account picker attaches its handlers after loading: click until the form shows.
  await expect(async () => {
    await popup.locator('#add-account-button').click();
    await expect(popup.locator('#email-input')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await popup.locator('#email-input').fill(ALICE);
  await popup.locator('#sign-in').click();
  await expect(page.getByTestId('calendar-preview')).toBeVisible({ timeout: 20_000 });
  const dialog = await openData(page);
  await expect(dialog.getByTestId('signed-in-email')).toHaveText(ALICE);
  expect(errors).toEqual([]);
});

test('a closed popup shows «Окно входа закрыто»', async ({ page }) => {
  await page.goto('./');
  const popupOpens = page.waitForEvent('popup');
  await page.getByRole('button', { name: ru.login.signIn }).click();
  await (await popupOpens).close();
  await expect(page.getByTestId('login-error')).toHaveText(ru.login.errors.popupClosed, {
    timeout: 20_000,
  });
  await expect(page.getByRole('button', { name: ru.login.signIn })).toBeEnabled();
});

test('an account not on the allowlist sees «Нет доступа» with its e-mail, and can sign out', async ({
  page,
}) => {
  await useAccount(page, EVE);
  await page.goto('./');
  await page.getByRole('button', { name: ru.login.signIn }).click();
  const screen = page.getByTestId('no-access');
  await expect(screen).toContainText(`${ru.account.signedInAs} ${EVE}`, { timeout: 20_000 });
  // Nothing was written: the seed needs a member.
  expect(await readDoc('data/main')).toBeUndefined();
  await screen.getByRole('button', { name: ru.account.signOut }).click();
  await expect(page.getByTestId('login-screen')).toBeVisible();
});

test('two users keep their own year, format and filter without conflicts', async ({
  page,
  browser,
  baseURL,
}) => {
  await signInAs(page, ALICE);
  const bob = await newUser(browser, baseURL);
  await signInAs(bob.page, BOB);

  await showYear(page, SEED_YEAR);
  await page.getByLabel(ru.toolbar.format).selectOption('h2');
  await showYear(bob.page, 2031);
  await expectSaved(page);
  await expectSaved(bob.page);
  await expect(page.getByTestId('conflict-dialog')).toHaveCount(0);
  await expect(bob.page.getByTestId('conflict-dialog')).toHaveCount(0);

  await page.reload();
  await bob.page.reload();
  await expect(page.getByRole('spinbutton')).toHaveValue(String(SEED_YEAR));
  await expect(page.getByLabel(ru.toolbar.format)).toHaveValue('h2');
  await expect(bob.page.getByRole('spinbutton')).toHaveValue('2031');
  await expect(bob.page.getByLabel(ru.toolbar.format)).toHaveValue('year');
  // Personal settings never raise the revision of the shared data.
  expect((await readDoc('data/main'))?.revision).toBe(1);
  await bob.context.close();
});

test('«Выйти» clears the local cache and shows the login screen', async ({ page }) => {
  await signInAs(page, ALICE);
  expect(await cachedDocuments(page)).toBeGreaterThan(0);
  const dialog = await openData(page);
  await dialog.getByRole('button', { name: ru.account.signOut }).click();
  await expect(page.getByTestId('login-screen')).toBeVisible({ timeout: 20_000 });
  expect(await cachedDocuments(page)).toBe(0);
});

test('«Выйти» in one tab clears the cache and signs the other tab out too (SPEC 4.6, 5.13)', async ({
  page,
  context,
}) => {
  await signInAs(page, ALICE);
  // A second tab of the same browser: it shares the session and the local cache.
  const other = await context.newPage();
  await useAccount(other, ALICE);
  await other.goto('./');
  await expect(other.getByTestId('calendar-preview')).toBeVisible({ timeout: 20_000 });
  // A change in the other tab that is still waiting for its autosave is lost (SPEC 4.6).
  await other.getByRole('spinbutton').fill('2033');

  const dialog = await openData(page);
  await dialog.getByRole('button', { name: ru.account.signOut }).click();
  await expect(page.getByTestId('login-screen')).toBeVisible({ timeout: 20_000 });
  // The other tab does not keep the cache: Firestore closes its copy, so it is cleared.
  await expect(page.getByTestId('login-notice')).toHaveCount(0);
  expect(await cachedDocuments(page)).toBe(0);

  // The other tab follows to the login screen and says why.
  await expect(other.getByTestId('login-screen')).toBeVisible({ timeout: 20_000 });
  await expect(other.getByTestId('login-notice')).toHaveText(ru.login.notices.otherTab);
  await expect(other.getByTestId('calendar-preview')).toHaveCount(0);
  // Signing in again clears the notice.
  await other.getByTestId('login-screen').getByRole('button', { name: ru.login.signIn }).click();
  await expect(other.getByTestId('calendar-preview')).toBeVisible({ timeout: 20_000 });
  await expect(other.getByTestId('login-notice')).toHaveCount(0);
});
