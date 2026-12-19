// Storage flows of the store and the UI (SPEC 4.2–4.4, 4.10) on memoryStorage through the test
// flag; it keeps the Firestore documents and simulates other users and failures
// (`window.__KALENDAR_TEST__.memory`). The same flows against the emulators come in M11.
import { expect, test, type Page } from '@playwright/test';
import { ru } from '../../src/i18n/ru.ts';
import type { DataFile } from '../../src/domain/types.ts';
import { createMemoryStorage, type MemoryStorage } from '../../src/storage/memoryStorage.ts';
import { serializeDataFile } from '../../src/storage/schema.ts';
import fixture from '../fixtures/v3-minimal.json' with { type: 'json' };
import {
  clickDay,
  collectErrors,
  openWithSeed,
  SEED_YEAR,
  showYear,
  useMemoryStorage,
} from './helpers.ts';

type MemoryControl =
  { op: 'externalSave' } | { op: 'failSaves'; kind: 'failed' | 'tooLarge'; count: number };

/** The test flag as the page holds it (the app's vite-env types are not part of the e2e build). */
type TestWindow = Window & { __KALENDAR_TEST__?: { memory?: MemoryStorage } };

/** Calls a control of the memory storage inside the page. */
async function memory(page: Page, control: MemoryControl): Promise<void> {
  await page.evaluate((c) => {
    const m = (window as TestWindow).__KALENDAR_TEST__?.memory;
    if (m === undefined) throw new Error('No memory storage');
    if (c.op === 'externalSave') m.externalSave((d: DataFile) => ({ ...d, appVersion: 'other' }));
    else m.failSaves(c.kind, c.count);
  }, control);
}

async function storedRevision(page: Page): Promise<unknown> {
  return page.evaluate(
    () => (window as TestWindow).__KALENDAR_TEST__?.memory?.documents().main?.revision,
  );
}

async function waitSaved(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
}

const eventRows = (page: Page) => page.getByTestId('event-list').getByRole('row');

/** Deletes «ТрансРоссия» (16–18 March 2027) through its dialog. */
async function deleteFirstEvent(page: Page) {
  await clickDay(page, '2027-03-17');
  const dialog = page.getByTestId('event-dialog');
  await dialog.getByRole('button', { name: ru.common.delete }).click();
  await expect(dialog).toBeHidden();
}

test('seeds an empty database on the first open; a reload keeps data and settings', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openWithSeed(page);
  await expect(eventRows(page)).toHaveCount(10); // 9 seed events + header
  expect(await storedRevision(page)).toBe(1);

  await deleteFirstEvent(page);
  await page.getByLabel(ru.toolbar.format).selectOption('h2');
  await waitSaved(page);
  expect(await storedRevision(page)).toBe(2);

  await page.reload();
  await expect(page.getByTestId('calendar-preview')).toHaveAttribute('data-format', 'h2');
  await expect(page.getByRole('spinbutton')).toHaveValue(String(SEED_YEAR));
  await page.getByLabel(ru.toolbar.format).selectOption('year');
  await expect(eventRows(page)).toHaveCount(9);
  // Not seeded again.
  expect(await storedRevision(page)).toBe(2);
  expect(errors).toEqual([]);
});

test('loads the seed only when the database is empty', async ({ page }) => {
  const scripts: string[] = [];
  page.on('request', (r) => {
    if (r.resourceType() === 'script') scripts.push(r.url());
  });
  await useMemoryStorage(page, { initialData: serializeDataFile(fixture as DataFile) });
  await page.goto('./');
  await expect(page.getByTestId('calendar-preview')).toBeVisible();
  expect(scripts.some((u) => /\/seed-[^/]*\.js$/.test(u))).toBe(false);

  const fresh = await page.context().newPage();
  const freshScripts: string[] = [];
  fresh.on('request', (r) => {
    if (r.resourceType() === 'script') freshScripts.push(r.url());
  });
  await useMemoryStorage(fresh);
  await fresh.goto('./');
  await expect(fresh.getByTestId('calendar-preview')).toBeVisible();
  expect(freshScripts.some((u) => /\/seed-[^/]*\.js$/.test(u))).toBe(true);
});

test.describe('another user saved in between', () => {
  async function conflict(page: Page) {
    await openWithSeed(page);
    await waitSaved(page);
    await memory(page, { op: 'externalSave' });
    await deleteFirstEvent(page);
    const dialog = page.getByTestId('conflict-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(ru.conflict.title);
    await expect(dialog).toContainText(ru.conflict.text);
    await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'error');
    return dialog;
  }

  test('«Загрузить заново» loads the current data and drops this window’s change', async ({
    page,
  }) => {
    const dialog = await conflict(page);
    await dialog.getByRole('button', { name: ru.conflict.reload }).click();
    await expect(dialog).toBeHidden();
    await showYear(page, SEED_YEAR);
    await expect(eventRows(page)).toHaveCount(10);
    await waitSaved(page);
  });

  test('«Перезаписать» writes this window’s data over the other save', async ({ page }) => {
    const dialog = await conflict(page);
    await dialog.getByRole('button', { name: ru.conflict.overwrite }).click();
    await expect(dialog).toBeHidden();
    await waitSaved(page);
    expect(await storedRevision(page)).toBe(3);
    await page.reload();
    await showYear(page, SEED_YEAR);
    await expect(eventRows(page)).toHaveCount(9);
  });
});

test('a failed save keeps the data, shows the banner and retries', async ({ page }) => {
  await openWithSeed(page);
  await waitSaved(page);
  await memory(page, { op: 'failSaves', kind: 'failed', count: 1 });
  await deleteFirstEvent(page);
  const banner = page.getByTestId('save-error');
  await expect(banner).toContainText(ru.save.failed);
  await expect(eventRows(page)).toHaveCount(9);

  const downloading = page.waitForEvent('download');
  await banner.getByRole('button', { name: ru.save.downloadBackup }).click();
  expect((await downloading).suggestedFilename()).toMatch(/^kalendar-data_.*\.json$/);

  await banner.getByRole('button', { name: ru.save.retry }).click();
  await expect(banner).toBeHidden();
  await waitSaved(page);
});

test('a main document over the limit shows «Слишком много данных»', async ({ page }) => {
  await openWithSeed(page);
  await waitSaved(page);
  await memory(page, { op: 'failSaves', kind: 'tooLarge', count: 1 });
  await deleteFirstEvent(page);
  await expect(page.getByTestId('save-error')).toHaveAttribute('data-error', 'tooLarge');
  await expect(page.getByTestId('save-error')).toContainText(ru.save.tooLarge);
});

test('invalid data shows its screen and is never saved over', async ({ page }) => {
  const documents = {
    main: { revision: 1, countryOrder: [], app: 'kalendar-vystavok', schemaVersion: 3 },
    countries: {},
    logos: {},
    users: {},
  };
  await useMemoryStorage(page, { documents });
  await page.goto('./');
  const screen = page.getByTestId('invalid-screen');
  await expect(screen).toContainText(ru.invalid.title);
  await screen.getByText(ru.invalid.details).click();
  await expect(screen.locator('pre')).toContainText('events');
  await screen.getByRole('button', { name: ru.invalid.retry }).click();
  await expect(screen).toBeVisible();
  expect(
    await page.evaluate(() => (window as TestWindow).__KALENDAR_TEST__?.memory?.documents().main),
  ).toEqual(documents.main);
});

test('a start-up error offers «Повторить»', async ({ page }) => {
  await useMemoryStorage(page, { signedOut: true });
  await page.goto('./');
  const screen = page.getByTestId('startup-error');
  await expect(screen).toContainText(ru.startup.title);
  await expect(screen).toContainText(ru.startup.reasons.denied);
  await screen.getByRole('button', { name: ru.startup.retry }).click();
  await expect(screen).toBeVisible();
  await expect(page.getByText(ru.loading)).toHaveCount(0);
});

test('data of a newer app version opens read-only', async ({ page }) => {
  // Documents as a newer app would store them (the test flag's initialData is migrated data).
  const newer = { ...fixture, schemaVersion: 99 } as unknown as DataFile;
  await useMemoryStorage(page, { documents: createMemoryStorage({ initial: newer }).documents() });
  await page.goto('./');
  await expect(page.getByTestId('read-only-banner')).toContainText(ru.readOnly.newerVersion);
  await expect(page.getByRole('button', { name: ru.editing.newEvent })).toBeDisabled();
  await expect(page.getByTestId('save-status')).toHaveCount(0);
});
