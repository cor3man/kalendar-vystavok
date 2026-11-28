// SPEC 5.5 directions and groups, 5.11 «Слои», 3.2 filter subtitle (M7).
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { ru } from '../../src/i18n/ru.ts';
import { collectErrors, openWithSeed } from './helpers.ts';

test.use({ viewport: { width: 1280, height: 1100 } });

const catalogue = (page: Page) => page.getByTestId('catalogue-dialog');
const panel = (page: Page) => page.getByTestId('layers-panel');
const chip = (page: Page) => page.getByTestId('layers-chip');
const listRows = (page: Page) => page.getByTestId('event-list').locator('tbody tr');
const layersButton = (page: Page) =>
  page.getByRole('toolbar').getByRole('button', { name: ru.layers.open, exact: true });

/** All text drawn in the preview, joined. */
async function previewText(page: Page): Promise<string> {
  const texts = await page.getByTestId('calendar-preview').locator('svg text').allTextContents();
  return texts.join(' ');
}

async function pdfText(page: Page): Promise<string> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: ru.pdf.download }).click();
  const download = await downloading;
  // The file name does not change with a filter (SPEC 5.11).
  expect(download.suggestedFilename()).toBe('Kalendar_2027_year.pdf');
  const data = new Uint8Array(await readFile(await download.path()));
  const pdfPage = await (await getDocument({ data }).promise).getPage(1);
  const content = await pdfPage.getTextContent();
  return content.items.map((i) => ('str' in i ? i.str : '')).join(' ');
}

async function openTab(page: Page, name: string) {
  await catalogue(page).getByRole('tab', { name }).click();
}

async function addNamed(page: Page, addLabel: string, testId: string, name: string) {
  await catalogue(page).getByRole('button', { name: addLabel }).click();
  const form = page.getByTestId(testId);
  await form.getByLabel(ru.catalogue.name).fill(name);
  await form.getByRole('button', { name: ru.common.save }).click();
  await expect(form).toBeHidden();
}

/** Opens an exhibition of the catalogue, sets its direction and groups, saves. */
async function assign(page: Page, exhibition: string, direction: string, groups: string[] = []) {
  await catalogue(page)
    .getByRole('button', { name: `${ru.common.edit}: ${exhibition}`, exact: true })
    .click();
  const form = page.getByTestId('exhibition-form');
  await form.getByLabel(ru.catalogue.direction).selectOption({ label: direction });
  for (const g of groups) await form.getByRole('checkbox', { name: g }).check();
  await form.getByRole('button', { name: ru.common.save }).click();
  await expect(form).toBeHidden();
}

/** Seed + directions «Транспорт», «Логистика» and group «Главные», assigned to two exhibitions. */
async function setUpCatalogue(page: Page) {
  await page.getByRole('button', { name: ru.editing.catalogue }).click();
  await openTab(page, ru.catalogue.directionsTab);
  await expect(catalogue(page).getByText(ru.catalogue.noDirections)).toBeVisible();
  await addNamed(page, ru.catalogue.addDirection, 'direction-form', 'Логистика');
  await addNamed(page, ru.catalogue.addDirection, 'direction-form', 'Транспорт');
  await catalogue(page)
    .getByRole('button', { name: ru.catalogue.moveUp('Транспорт') })
    .click();
  const names = catalogue(page).getByTestId('direction-table').locator('tbody tr td:nth-child(2)');
  await expect(names).toHaveText(['Транспорт', 'Логистика']);
  // Focus stays on the moved row (its ↑ is now disabled, so on its ↓).
  await expect(
    catalogue(page).getByRole('button', { name: ru.catalogue.moveDown('Транспорт') }),
  ).toBeFocused();

  await openTab(page, ru.catalogue.groupsTab);
  await addNamed(page, ru.catalogue.addGroup, 'group-form', 'Главные');

  await openTab(page, ru.catalogue.exhibitionsTab);
  await assign(page, 'ТрансРоссия', 'Транспорт', ['Главные']);
  await assign(page, 'Transport logistic', 'Транспорт');
  const row = catalogue(page)
    .getByRole('row', { name: /ТрансРоссия/ })
    .first();
  await expect(row).toContainText('Транспорт');
  await expect(row).toContainText('Главные');

  await openTab(page, ru.catalogue.directionsTab);
  const transport = catalogue(page).getByRole('row', { name: /Транспорт/ });
  await expect(transport.locator('td').nth(2)).toHaveText('2');
  await catalogue(page).getByRole('button', { name: ru.common.close }).click();
  await expect(catalogue(page)).toBeHidden();
}

test('directions and groups filter the preview, the list, the warnings and the PDF', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await openWithSeed(page);
  await setUpCatalogue(page);
  await expect(listRows(page)).toHaveCount(9);
  await expect(chip(page)).toBeHidden();

  // A missing flag shows a warning while its event is visible.
  await page.getByRole('button', { name: ru.editing.catalogue }).click();
  await openTab(page, ru.catalogue.countriesTab);
  await catalogue(page)
    .getByRole('button', { name: `${ru.common.edit}: Германия` })
    .click();
  await page
    .getByTestId('country-form')
    .getByRole('button', { name: ru.catalogue.removeImage })
    .click();
  await page.getByTestId('country-form').getByRole('button', { name: ru.common.save }).click();
  await catalogue(page).getByRole('button', { name: ru.common.close }).click();
  await expect(page.getByTestId('warnings')).toContainText(
    ru.warnings.missingFlag('Transport logistic'),
  );

  await layersButton(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(layersButton(page)).toHaveAttribute('aria-expanded', 'true');
  await panel(page).getByRole('checkbox', { name: 'Транспорт' }).check();
  await expect(listRows(page)).toHaveCount(2);
  await expect(chip(page)).toContainText('Направление: Транспорт');
  expect(await previewText(page)).toContain('Направление: Транспорт');
  expect(await previewText(page)).not.toContain('ЛогистикаЭкспо');

  await panel(page).getByRole('checkbox', { name: 'Москва' }).check();
  await expect(listRows(page)).toHaveCount(1);
  await expect(listRows(page)).toContainText('ТрансРоссия');
  await expect(chip(page)).toContainText('Направление: Транспорт · Город: Москва');
  // Transport logistic (Мюнхен, no flag now) is filtered out, and so is its warning.
  await expect(page.getByTestId('warnings')).toBeHidden();

  // Esc closes the panel and returns the focus to the button; the filter stays.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(layersButton(page)).toBeFocused();

  const text = await pdfText(page);
  expect(text).toContain('Направление: Транспорт · Город: Москва');
  expect(text).toContain('ТрансРоссия');
  expect(text).not.toContain('Transport');
  expect(text).not.toContain('ЛогистикаЭкспо');

  // Groups: «Главные» only (direction and city unchecked via «Показать все» first).
  await layersButton(page).click();
  await panel(page).getByRole('button', { name: ru.layers.showAll }).click();
  await expect(chip(page)).toBeHidden();
  await expect(listRows(page)).toHaveCount(9);
  await panel(page).getByRole('checkbox', { name: 'Главные' }).check();
  await panel(page).getByRole('checkbox', { name: ru.layers.noDirection }).check();
  // OR within directions has only «Без направления»; AND with the group: nothing matches.
  await expect(page.getByTestId('event-list')).toBeHidden();
  await panel(page).getByRole('checkbox', { name: ru.layers.noDirection }).uncheck();
  await expect(listRows(page)).toHaveCount(1);

  // A click outside closes the panel; "×" on the chip shows all.
  await page.getByTestId('calendar-preview').click({ position: { x: 5, y: 5 } });
  await expect(panel(page)).toBeHidden();
  await chip(page).getByRole('button', { name: ru.layers.reset }).click();
  await expect(chip(page)).toBeHidden();
  await expect(listRows(page)).toHaveCount(9);
  expect(errors).toEqual([]);
});

test('deleting a direction in use asks first and is one undo step', async ({ page }) => {
  await openWithSeed(page);
  await setUpCatalogue(page);
  await page.getByRole('button', { name: ru.editing.catalogue }).click();
  await openTab(page, ru.catalogue.directionsTab);
  await catalogue(page)
    .getByRole('button', { name: `${ru.common.delete}: Транспорт` })
    .click();
  const confirm = page.getByRole('dialog', { name: ru.catalogue.deleteDirectionTitle });
  await expect(confirm).toContainText(ru.catalogue.deleteDirectionText('Транспорт', 2));
  await confirm.getByRole('button', { name: ru.common.delete }).click();
  await expect(catalogue(page).getByRole('row', { name: /Транспорт/ })).toHaveCount(0);
  await openTab(page, ru.catalogue.exhibitionsTab);
  await expect(
    catalogue(page)
      .getByRole('row', { name: /ТрансРоссия/ })
      .first(),
  ).toContainText(ru.catalogue.noDirection);
  await catalogue(page).getByRole('button', { name: ru.common.close }).click();

  await page.getByRole('button', { name: ru.editing.undo }).click();
  await page.getByRole('button', { name: ru.editing.catalogue }).click();
  await expect(
    catalogue(page)
      .getByRole('row', { name: /ТрансРоссия/ })
      .first(),
  ).toContainText('Транспорт');
});

test('the filter survives a reload', async ({ page }) => {
  await page.addInitScript(() => {
    const picker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('layers', { create: true });
    Object.assign(window, { showDirectoryPicker: picker });
  });
  await page.goto('./');
  await page.getByRole('button', { name: ru.start.create }).click();
  await expect(page.getByTestId('calendar-preview')).toBeVisible();

  await layersButton(page).click();
  await panel(page).getByRole('checkbox', { name: 'Москва' }).check();
  await expect(listRows(page)).toHaveCount(3);
  // Not an undo step.
  await expect(page.getByRole('button', { name: ru.editing.undo })).toBeDisabled();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  await page.reload();
  await expect(page.getByTestId('calendar-preview')).toBeVisible();
  await expect(chip(page)).toContainText('Город: Москва');
  await expect(listRows(page)).toHaveCount(3);
  expect(await previewText(page)).toContain('Город: Москва');
});
