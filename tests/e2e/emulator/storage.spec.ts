// SPEC 7.2 v2.0 storage flows against the Auth and Firestore emulators with the real security rules.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { ru } from '../../../src/i18n/ru.ts';
import { clickDay, SEED_YEAR, showYear } from '../helpers.ts';
import {
  ALICE,
  BOB,
  expectSaved,
  newUser,
  openData,
  readDoc,
  resetEmulators,
  signInAs,
  useAccount,
  writeDoc,
} from './helpers.ts';

const V1_FIXTURE = 'tests/fixtures/v1-minimal.json';

const list = (page: Page) => page.getByTestId('event-list');

test.beforeEach(async () => {
  await resetEmulators();
});

/** Signs in and shows the seed's year. */
async function open(page: Page, email: string): Promise<void> {
  await signInAs(page, email);
  await showYear(page, SEED_YEAR);
}

/** Deletes the event on a day through its dialog (one data change). */
async function deleteEventOn(page: Page, iso: string): Promise<void> {
  await clickDay(page, iso);
  await page.getByTestId('event-dialog').getByRole('button', { name: ru.common.delete }).click();
  await expect(page.getByTestId('event-dialog')).toHaveCount(0);
}

async function revision(): Promise<unknown> {
  return (await readDoc('data/main'))?.revision;
}

async function pdfText(page: Page): Promise<string> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: ru.pdf.download }).click();
  const data = new Uint8Array(await readFile(await (await downloading).path()));
  const pdfPage = await (await getDocument({ data }).promise).getPage(1);
  const content = await pdfPage.getTextContent();
  return content.items.map((i) => ('str' in i ? i.str : '')).join(' ');
}

test('the first sign-in seeds an empty database exactly once, even when two users race', async ({
  page,
  browser,
  baseURL,
}) => {
  const bob = await newUser(browser, baseURL);
  await Promise.all([open(page, ALICE), open(bob.page, BOB)]);
  expect(await revision()).toBe(1);
  await expect(list(page)).toContainText('ТрансРоссия');
  await expect(list(bob.page)).toContainText('ТрансРоссия');
  await bob.context.close();
});

test('autosave writes a change; a reload keeps it; another user sees it after a reload', async ({
  page,
  browser,
  baseURL,
}) => {
  await open(page, ALICE);
  const bob = await newUser(browser, baseURL);
  await open(bob.page, BOB);
  await deleteEventOn(page, `${String(SEED_YEAR)}-03-17`);
  await expectSaved(page);
  expect(await revision()).toBe(2);

  await page.reload();
  await showYear(page, SEED_YEAR);
  await expect(list(page)).not.toContainText('ТрансРоссия');
  // No live listener (Decision 32): Bob sees the change after a reload.
  await expect(list(bob.page)).toContainText('ТрансРоссия');
  await bob.page.reload();
  await showYear(bob.page, SEED_YEAR);
  await expect(list(bob.page)).not.toContainText('ТрансРоссия');
  await bob.context.close();
});

test.describe('another user saved in between (SPEC 4.3)', () => {
  async function conflict(page: Page, browser: Parameters<typeof newUser>[0], baseURL?: string) {
    await open(page, ALICE);
    const bob = await newUser(browser, baseURL);
    await open(bob.page, BOB);
    await deleteEventOn(page, `${String(SEED_YEAR)}-03-17`);
    await expectSaved(page);
    await deleteEventOn(bob.page, `${String(SEED_YEAR)}-11-10`);
    const dialog = bob.page.getByTestId('conflict-dialog');
    await expect(dialog).toContainText(ru.conflict.title, { timeout: 15_000 });
    return { bob, dialog };
  }

  test('«Загрузить заново» loads the other user’s data', async ({ page, browser, baseURL }) => {
    const { bob, dialog } = await conflict(page, browser, baseURL);
    await dialog.getByRole('button', { name: ru.conflict.reload }).click();
    await showYear(bob.page, SEED_YEAR);
    await expect(list(bob.page)).not.toContainText('ТрансРоссия');
    await expect(list(bob.page)).toContainText('Ташкент');
    expect(await revision()).toBe(2);
    await bob.context.close();
  });

  test('«Перезаписать» writes this window’s data over it', async ({ page, browser, baseURL }) => {
    const { bob, dialog } = await conflict(page, browser, baseURL);
    await dialog.getByRole('button', { name: ru.conflict.overwrite }).click();
    await expectSaved(bob.page);
    expect(await revision()).toBe(3);
    await page.reload();
    await showYear(page, SEED_YEAR);
    await expect(list(page)).toContainText('ТрансРоссия');
    await expect(list(page)).not.toContainText('Ташкент');
    await bob.context.close();
  });
});

test('invalid data: its screen, then «Загрузить из файла» with the automatic download', async ({
  page,
}) => {
  await writeDoc('data/main', { revision: 4, countryOrder: [], app: 'kalendar-vystavok' });
  await useAccount(page, ALICE);
  await page.goto('./');
  await page.getByRole('button', { name: ru.login.signIn }).click();
  const screen = page.getByTestId('invalid-screen');
  await expect(screen).toBeVisible({ timeout: 20_000 });
  await screen.getByTestId('invalid-import-file').setInputFiles(V1_FIXTURE);
  const downloading = page.waitForEvent('download');
  await page.getByTestId('import-dialog').getByRole('button', { name: ru.data.importDo }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^kalendar-data_invalid_.*\.json$/);
  const raw = JSON.parse(await readFile(await download.path(), 'utf8')) as {
    main: { revision: number };
  };
  expect(raw.main.revision).toBe(4);
  await expect(page.getByTestId('calendar-preview')).toBeVisible();
  expect(await revision()).toBe(5);
  await page.reload();
  await expect(page.getByTestId('calendar-preview')).toBeVisible({ timeout: 20_000 });
});

test('export, and import of a 1.x file with the automatic download first; it prints', async ({
  page,
}) => {
  await open(page, ALICE);
  let dialog = await openData(page);
  const exporting = page.waitForEvent('download');
  await dialog.getByRole('button', { name: ru.data.export }).click();
  expect((await exporting).suggestedFilename()).toMatch(/^kalendar-data_\d{4}-\d{2}-\d{2}\.json$/);

  await dialog.getByTestId('import-file').setInputFiles(V1_FIXTURE);
  const before = page.waitForEvent('download');
  await page.getByTestId('import-dialog').getByRole('button', { name: ru.data.importDo }).click();
  expect((await before).suggestedFilename()).toMatch(/^kalendar-data_before-import_.*\.json$/);
  await expectSaved(page);
  expect(await revision()).toBe(2);

  await page.reload();
  await showYear(page, SEED_YEAR);
  await expect(list(page)).toContainText('Test Expo');
  dialog = await openData(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await pdfText(page)).toContain('Test Expo');
});
