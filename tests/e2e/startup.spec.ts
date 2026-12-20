// Login, start-up and offline flows (SPEC 4.6, 4.10, 5.13) on the memory backend of the test flag,
// with faults injected through it. The same flows against the Firebase emulators are in
// tests/e2e/emulator/.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { DataFile } from '../../src/domain/types.ts';
import { ru } from '../../src/i18n/ru.ts';
import type { MemoryStorage } from '../../src/storage/memoryStorage.ts';
import { serializeDataFile } from '../../src/storage/schema.ts';
import { STEP_TIMEOUT_MS } from '../../src/state/startup.ts';
import fixture from '../fixtures/v3-minimal.json' with { type: 'json' };
import { collectErrors, openWithSeed, useMemoryStorage } from './helpers.ts';

/** The test flag as the page holds it (the app's vite-env types are not part of the e2e build). */
type TestWindow = Window & { __KALENDAR_TEST__?: { memory?: MemoryStorage; offline?: boolean } };

const loading = (page: Page) => page.getByText(ru.loading, { exact: true });

async function openData(page: Page) {
  await page.getByRole('button', { name: ru.data.open, exact: true }).click();
  const dialog = page.getByTestId('data-dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

async function storedEvents(page: Page): Promise<number> {
  return page.evaluate(() => {
    const docs = (window as TestWindow).__KALENDAR_TEST__?.memory?.documents();
    const events = (docs?.main as { events?: unknown[] } | null)?.events;
    return events?.length ?? -1;
  });
}

/** The memory user's stored `lastYear` (personal settings, SPEC 4.2). */
async function storedLastYear(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const docs = (window as TestWindow).__KALENDAR_TEST__?.memory?.documents();
    const user = docs?.users['test-user'] as { settings?: { lastYear?: number } } | undefined;
    return user?.settings?.lastYear ?? null;
  });
}

test.describe('login (SPEC 5.13)', () => {
  test('signs in from the login screen; a reload keeps the session', async ({ page }) => {
    const errors = collectErrors(page);
    await useMemoryStorage(page, { signedOut: true });
    await page.goto('./');
    const login = page.getByTestId('login-screen');
    await expect(login.getByRole('heading', { name: ru.login.title })).toBeVisible();
    await login.getByRole('button', { name: ru.login.signIn }).click();
    await expect(page.getByTestId('calendar-preview')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('calendar-preview')).toBeVisible();
    const dialog = await openData(page);
    await expect(dialog.getByTestId('signed-in-email')).toHaveText('test.user@example.com');
    expect(errors).toEqual([]);
  });

  for (const kind of ['popupClosed', 'popupBlocked', 'offline', 'failed'] as const) {
    test(`shows «${ru.login.errors[kind]}» under the button`, async ({ page }) => {
      await useMemoryStorage(page, { signedOut: true, failSignIn: kind });
      await page.goto('./');
      const login = page.getByTestId('login-screen');
      await login.getByRole('button', { name: ru.login.signIn }).click();
      await expect(login.getByTestId('login-error')).toHaveText(ru.login.errors[kind]);
      await expect(login.getByRole('button', { name: ru.login.signIn })).toBeEnabled();
      await expect(login.getByText(ru.login.details)).toHaveCount(kind === 'failed' ? 1 : 0);
    });
  }

  test('an account that is not allowed sees «Нет доступа» with its e-mail and «Выйти»', async ({
    page,
  }) => {
    await useMemoryStorage(page, { notMember: true });
    await page.goto('./');
    const screen = page.getByTestId('no-access');
    await expect(screen.getByRole('heading', { name: ru.noAccess.title })).toBeVisible();
    await expect(screen).toContainText(`${ru.account.signedInAs} test.user@example.com`);
    await screen.getByRole('button', { name: ru.account.signOut }).click();
    await expect(page.getByTestId('login-screen')).toBeVisible();
  });

  test('«Выйти» in the Data dialog saves first, then shows the login screen', async ({ page }) => {
    await openWithSeed(page);
    // A change still waiting for its 800 ms autosave when «Выйти» is clicked.
    await page.getByRole('spinbutton').fill('2032');
    const dialog = await openData(page);
    await dialog.getByRole('button', { name: ru.account.signOut }).click();
    await expect(page.getByTestId('login-screen')).toBeVisible();
    expect(await storedLastYear(page)).toBe(2032);
    // The local cache is gone with the session (SPEC 4.6).
    const cache = await page.evaluate(() => {
      const raw = sessionStorage.getItem('kalendar-test-memory');
      return raw === null ? null : (JSON.parse(raw) as { cache: unknown }).cache;
    });
    expect(cache).toBeNull();
  });

  test('«Выйти» that cannot clear the local copy says so on the login screen', async ({ page }) => {
    await useMemoryStorage(page, { signOutCacheBusy: true });
    await page.goto('./');
    await expect(page.getByTestId('calendar-preview')).toBeVisible();
    const dialog = await openData(page);
    await dialog.getByRole('button', { name: ru.account.signOut }).click();
    const screen = page.getByTestId('login-screen');
    await expect(screen).toBeVisible();
    await expect(screen.getByRole('alert')).toHaveText(ru.login.notices.cacheKept);
    // Only once: a later reload shows the plain login screen.
    await page.reload();
    await expect(page.getByTestId('login-screen')).toBeVisible();
    await expect(page.getByTestId('login-notice')).toHaveCount(0);
  });

  test('«Выйти» with changes that cannot be saved asks first', async ({ page }) => {
    await openWithSeed(page);
    await page.context().setOffline(true);
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await page.getByRole('spinbutton').fill('2031');
    const dialog = await openData(page);
    await dialog.getByRole('button', { name: ru.account.signOut }).click();
    const confirm = page.getByRole('dialog', { name: ru.account.unsavedTitle });
    await expect(confirm).toContainText(ru.account.unsavedText);
    await confirm.getByRole('button', { name: ru.common.cancel }).click();
    await expect(page.getByTestId('calendar-preview')).toBeVisible();
    await dialog.getByRole('button', { name: ru.account.signOut }).click();
    const again = page.getByRole('dialog', { name: ru.account.unsavedTitle });
    await expect(again).toBeVisible();
    // Signing out reloads the page; without the service worker (blocked in tests) that needs
    // the network.
    await page.context().setOffline(false);
    await again.getByRole('button', { name: ru.account.signOut }).click();
    await expect(page.getByTestId('login-screen')).toBeVisible();
  });
});

test.describe('start-up (SPEC 4.10)', () => {
  test('a failed load ends on the error screen with «Повторить» and «Выйти»', async ({ page }) => {
    await useMemoryStorage(page, { failLoads: { kind: 'failed', count: 1 } });
    await page.goto('./');
    const screen = page.getByTestId('startup-error');
    await expect(screen).toContainText(ru.startup.title);
    await expect(screen).toContainText(ru.startup.reasons.failed);
    await expect(screen.getByRole('button', { name: ru.account.signOut })).toBeVisible();
    await screen.getByText(ru.startup.details).click();
    await expect(screen.locator('pre')).toContainText('Simulated load failure');
    await screen.getByRole('button', { name: ru.startup.retry }).click();
    await expect(page.getByTestId('calendar-preview')).toBeVisible();
  });

  test('«Выйти» on the error screen goes back to the login screen', async ({ page }) => {
    await useMemoryStorage(page, { failLoads: { kind: 'failed', count: 5 } });
    await page.goto('./');
    await page
      .getByTestId('startup-error')
      .getByRole('button', { name: ru.account.signOut })
      .click();
    await expect(page.getByTestId('login-screen')).toBeVisible();
  });

  for (const step of ['app', 'session', 'seed', 'load'] as const) {
    test(`a ${step} step that never finishes ends on the error screen after 15 s`, async ({
      page,
    }) => {
      await page.clock.install();
      await useMemoryStorage(page, { stall: step });
      await page.goto('./');
      await expect(loading(page)).toBeVisible();
      await page.clock.runFor(STEP_TIMEOUT_MS - 1000);
      await expect(loading(page)).toBeVisible();
      await page.clock.runFor(1000);
      const screen = page.getByTestId('startup-error');
      await expect(screen).toContainText(ru.startup.reasons.timeout);
      await expect(loading(page)).toHaveCount(0);
      if (step === 'app') return; // «Повторить» reloads the page: the next test covers that.
      await screen.getByRole('button', { name: ru.startup.retry }).click();
      await expect(page.getByTestId('calendar-preview')).toBeVisible();
    });
  }

  test('app code that fails to load: the error screen, and «Повторить» reloads the page', async ({
    page,
  }) => {
    await useMemoryStorage(page, { failApp: true });
    await page.goto('./');
    const screen = page.getByTestId('startup-error');
    await expect(screen).toContainText(ru.startup.reasons.failed);
    // Nobody is known to be signed in yet: no «Выйти».
    await expect(screen.getByRole('button', { name: ru.account.signOut })).toHaveCount(0);
    const reloading = page.waitForEvent('framenavigated');
    await screen.getByRole('button', { name: ru.startup.retry }).click();
    await reloading;
    await expect(page.getByTestId('startup-error')).toBeVisible();
  });

  test('invalid data: «Загрузить из файла» downloads the stored documents, then replaces them', async ({
    page,
  }) => {
    const documents = {
      main: { revision: 1, countryOrder: [], app: 'kalendar-vystavok', schemaVersion: 3 },
      countries: {},
      logos: {},
      users: {},
    };
    await useMemoryStorage(page, { documents });
    await page.goto('./');
    const screen = page.getByTestId('invalid-screen');
    await expect(screen.getByRole('button', { name: ru.account.signOut })).toBeVisible();
    await screen.getByTestId('invalid-import-file').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(serializeDataFile(fixture as DataFile)),
    });
    const confirm = page.getByTestId('import-dialog');
    await expect(confirm).toContainText(
      `${ru.data.counts.events}: ${String(fixture.events.length)}`,
    );
    const downloading = page.waitForEvent('download');
    await confirm.getByRole('button', { name: ru.data.importDo }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(
      /^kalendar-data_invalid_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/,
    );
    const raw = JSON.parse(await readFile(await download.path(), 'utf8')) as unknown;
    expect(raw).toMatchObject({ main: documents.main });
    await expect(page.getByTestId('calendar-preview')).toBeVisible();
    expect(await storedEvents(page)).toBe(fixture.events.length);
  });

  test('invalid data: a file that is not a data file changes nothing', async ({ page }) => {
    await useMemoryStorage(page, {
      documents: { main: { revision: 1, countryOrder: [] }, countries: {}, logos: {}, users: {} },
    });
    await page.goto('./');
    const screen = page.getByTestId('invalid-screen');
    await screen.getByTestId('invalid-import-file').setInputFiles({
      name: 'notes.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"hello": 1}'),
    });
    await expect(screen).toContainText(ru.data.importInvalid);
    await expect(page.getByTestId('import-dialog')).toHaveCount(0);
  });
});

test.describe('offline (SPEC 4.6)', () => {
  test('network off: banner, editing disabled, PDF works; back on: pending changes saved', async ({
    page,
  }) => {
    await openWithSeed(page);
    // The PDF code is a lazy chunk; without the service worker (blocked in tests) it must be
    // loaded once before the network goes away.
    const first = page.waitForEvent('download');
    await page.getByRole('button', { name: ru.pdf.download }).click();
    await first;
    await page.context().setOffline(true);
    await expect(page.getByTestId('offline-banner')).toHaveText(ru.offline);
    await expect(page.getByRole('button', { name: ru.editing.newEvent })).toBeDisabled();
    await expect(page.getByRole('button', { name: ru.editing.catalogue })).toBeDisabled();
    await expect(page.getByRole('button', { name: ru.editing.holidays })).toBeDisabled();
    // Year and format still work.
    await page.getByRole('spinbutton').fill('2030');
    await expect(page.getByRole('spinbutton')).toHaveValue('2030');
    // Personal settings work, the shared ones are disabled.
    await page.getByRole('button', { name: ru.settings.open }).click();
    const settings = page.getByTestId('settings-dialog');
    await expect(settings.getByLabel(ru.settings.heldMark)).toBeDisabled();
    await expect(settings.getByLabel(ru.settings.selectionDrag)).toBeEnabled();
    await settings.getByRole('button', { name: ru.common.close }).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: ru.pdf.download }).click();
    expect((await downloading).suggestedFilename()).toMatch(/\.pdf$/);

    await page.context().setOffline(false);
    await expect(page.getByTestId('offline-banner')).toHaveCount(0);
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
    expect(await storedLastYear(page)).toBe(2030);
    await expect(page.getByRole('button', { name: ru.editing.newEvent })).toBeEnabled();
  });

  test('start-up offline with cached data opens it read-only with the banner', async ({ page }) => {
    await openWithSeed(page);
    // From the next page load on, the memory storage starts without a connection.
    await page.addInitScript(() => {
      const flags = (window as TestWindow).__KALENDAR_TEST__;
      if (flags !== undefined) flags.offline = true;
    });
    await page.reload();
    await expect(page.getByTestId('calendar-preview')).toBeVisible();
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await expect(page.getByRole('button', { name: ru.editing.newEvent })).toBeDisabled();
  });

  test('start-up offline with no cached data: «Нет связи с сервером» and «Повторить»', async ({
    page,
  }) => {
    await useMemoryStorage(page, { offline: true });
    await page.goto('./');
    const screen = page.getByTestId('startup-error');
    await expect(screen).toContainText(ru.startup.reasons.offline);
    await expect(screen.getByRole('button', { name: ru.startup.retry })).toBeVisible();
  });
});
