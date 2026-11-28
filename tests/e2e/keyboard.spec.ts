// SPEC 7.1, 5.9: keyboard-only use. Every step below uses the keyboard; focus is visible, trapped
// in dialogs and returned to the opener.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { ru } from '../../src/i18n/ru.ts';
import { useMemoryStorage } from './helpers.ts';

/** Presses Tab until `target` has the focus; fails if it is not reachable. */
async function tabTo(page: Page, target: Locator, maxSteps = 200): Promise<void> {
  for (let i = 0; i < maxSteps; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Not reachable with Tab in ${String(maxSteps)} steps: ${target.toString()}`);
}

async function expectFocusVisible(target: Locator): Promise<void> {
  await expect(target).toBeFocused();
  const outline = await target.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).toBeGreaterThan(0);
}

test('create, open, delete and undo an exhibition without the mouse', async ({ page }) => {
  await useMemoryStorage(page);
  await page.goto('./');

  const create = page.getByRole('button', { name: ru.start.create });
  await tabTo(page, create);
  await expectFocusVisible(create);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('calendar-preview')).toBeVisible();

  // "+ Выставка": a new event on the first day of the page (1 January 2027).
  const newEvent = page.getByRole('button', { name: ru.editing.newEvent });
  await tabTo(page, newEvent);
  await expectFocusVisible(newEvent);
  await page.keyboard.press('Enter');
  const dialog = page.getByTestId('event-dialog');
  await expect(dialog).toBeVisible();
  const combobox = dialog.getByRole('combobox', { name: ru.eventDialog.exhibition });
  await expect(combobox).toBeFocused();

  // Focus never reaches the page behind the modal. (Chrome lets Tab pass from the last control
  // to its own toolbar and back, which leaves `document.body` as the active element meanwhile.)
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const inside = await dialog.evaluate(
      (d) => document.activeElement === document.body || d.contains(document.activeElement),
    );
    expect(inside).toBe(true);
  }
  await combobox.focus();

  await page.keyboard.type('CeMAT');
  await page.keyboard.press('Enter'); // picks "CeMAT Asia"
  await expect(combobox).toHaveValue('CeMAT Asia');
  await page.keyboard.press('Enter'); // "Сохранить"
  await expect(dialog).toBeHidden();
  await expect(newEvent).toBeFocused();

  const list = page.getByTestId('event-list');
  const row = list.getByRole('row', { name: /1 января 2027/ });
  await expect(row).toContainText('CeMAT Asia');

  // Open it from the event list and delete it.
  const open = row.getByRole('button');
  await tabTo(page, open);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await tabTo(page, dialog.getByRole('button', { name: ru.common.delete }));
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(row).toHaveCount(0);

  // «Удалено. Отменить» is reachable with Tab.
  const undo = page
    .getByTestId('delete-toast')
    .getByRole('button', { name: ru.eventDialog.undoDelete });
  await tabTo(page, undo);
  await expectFocusVisible(undo);
  await page.keyboard.press('Enter');
  await expect(row).toContainText('CeMAT Asia');
});

test('every dialog opens and closes from the keyboard and returns focus', async ({ page }) => {
  await useMemoryStorage(page);
  await page.goto('./');
  await tabTo(page, page.getByRole('button', { name: ru.start.create }));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('calendar-preview')).toBeVisible();

  const dialogs = [
    { button: ru.editing.catalogue, testId: 'catalogue-dialog' },
    { button: ru.editing.holidays, testId: 'holidays-dialog' },
    { button: ru.settings.open, testId: 'settings-dialog' },
    { button: ru.data.open, testId: 'data-dialog' },
  ];
  for (const { button, testId } of dialogs) {
    const opener = page.getByRole('button', { name: button, exact: true });
    await tabTo(page, opener);
    await page.keyboard.press('Enter');
    const dialog = page.getByTestId(testId);
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  }
});

test('«Слои» works from the keyboard: open, check, Esc returns focus, reset', async ({ page }) => {
  await useMemoryStorage(page);
  await page.goto('./');
  await tabTo(page, page.getByRole('button', { name: ru.start.create }));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('calendar-preview')).toBeVisible();

  const opener = page.getByRole('button', { name: ru.layers.open, exact: true });
  await tabTo(page, opener);
  await page.keyboard.press('Enter');
  const panel = page.getByTestId('layers-panel');
  await expect(panel).toBeVisible();
  // The first checkbox has the focus; Space checks it.
  const noDirection = panel.getByRole('checkbox', { name: ru.layers.noDirection });
  await expect(noDirection).toBeFocused();
  await page.keyboard.press('Space');
  await expect(noDirection).toBeChecked();
  await tabTo(page, panel.getByRole('button', { name: ru.layers.showAll }));
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(opener).toBeFocused();

  const reset = page.getByRole('button', { name: ru.layers.reset });
  await tabTo(page, reset);
  await expectFocusVisible(reset);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('layers-chip')).toBeHidden();
});

test('directions move up and down from the keyboard', async ({ page }) => {
  await useMemoryStorage(page);
  await page.goto('./');
  await tabTo(page, page.getByRole('button', { name: ru.start.create }));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('calendar-preview')).toBeVisible();

  await tabTo(page, page.getByRole('button', { name: ru.editing.catalogue, exact: true }));
  await page.keyboard.press('Enter');
  const dialog = page.getByTestId('catalogue-dialog');
  // Arrow keys move between the tabs, both ways.
  await tabTo(page, dialog.getByRole('tab', { name: ru.catalogue.exhibitionsTab }));
  await page.keyboard.press('ArrowLeft');
  await expect(dialog.getByRole('tab', { name: ru.catalogue.groupsTab })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  const tab = dialog.getByRole('tab', { name: ru.catalogue.directionsTab });
  await expect(tab).toBeFocused();
  await expect(tab).toHaveAttribute('aria-selected', 'true');

  for (const name of ['А', 'Б']) {
    await tabTo(page, dialog.getByRole('button', { name: ru.catalogue.addDirection }));
    await page.keyboard.press('Enter');
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('direction-form')).toBeHidden();
  }
  const down = dialog.getByRole('button', { name: ru.catalogue.moveDown('А') });
  await tabTo(page, down);
  await page.keyboard.press('Enter');
  const names = dialog.getByTestId('direction-table').locator('tbody tr td:nth-child(2)');
  await expect(names).toHaveText(['Б', 'А']);
  // At the end ↓ is disabled; the focus moves to ↑ of the same row.
  await expect(dialog.getByRole('button', { name: ru.catalogue.moveUp('А') })).toBeFocused();
});

test('logo import from the keyboard: pick, apply, focus returns', async ({ page }) => {
  // A lasting listener keeps Playwright's file-chooser interception on. With waitForEvent alone
  // it is switched on asynchronously, and a fast Enter can open the native picker instead.
  page.on('filechooser', () => undefined);
  await useMemoryStorage(page);
  await page.goto('./');
  await tabTo(page, page.getByRole('button', { name: ru.start.create }));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('calendar-preview')).toBeVisible();
  await tabTo(page, page.getByRole('button', { name: ru.editing.catalogue, exact: true }));
  await page.keyboard.press('Enter');

  const open = page.getByRole('button', { name: ru.logoImport.open });
  await tabTo(page, open);
  await expectFocusVisible(open);
  const choosing = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  const svg = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 1"><rect width="3" height="1"/></svg>',
  );
  await (
    await choosing
  ).setFiles({
    name: 'logos.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'ТрансРоссия.svg': svg })),
  });
  const report = page.getByTestId('logo-import-dialog');
  await expect(report).toBeVisible();
  const apply = report.getByRole('button', { name: ru.logoImport.apply });
  await tabTo(page, apply);
  await expectFocusVisible(apply);
  await page.keyboard.press('Enter');
  await expect(report).toBeHidden();
  await expect(open).toBeFocused();

  // Esc closes the report without changes and returns the focus too.
  const again = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (
    await again
  ).setFiles({
    name: 'logos.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'CeMAT Asia.svg': svg })),
  });
  await expect(report).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(report).toBeHidden();
  await expect(open).toBeFocused();
  await expect(page.getByTestId('catalogue-dialog')).toBeVisible();
});
