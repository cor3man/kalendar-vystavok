// SPEC 7.1, 5.9: WCAG 2.x A/AA audit (axe) of every screen and dialog.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { ru } from '../../src/i18n/ru.ts';
import { clickDay, openWithSeed, useMemoryStorage } from './helpers.ts';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectNoViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = violations.map(
    (v) =>
      `${v.id} (${v.impact ?? '?'}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(' ')).join('\n  ')}`,
  );
  expect(summary).toEqual([]);
}

test('start-up error screen', async ({ page }) => {
  await useMemoryStorage(page, { failLoads: { kind: 'failed', count: 10 } });
  await page.goto('./');
  await expect(page.getByTestId('startup-error')).toBeVisible();
  await expectNoViolations(page);
});

test('login screen, with a sign-in error', async ({ page }) => {
  await useMemoryStorage(page, { signedOut: true, failSignIn: 'failed' });
  await page.goto('./');
  await expect(page.getByTestId('login-screen')).toBeVisible();
  await expectNoViolations(page);
  await page.getByRole('button', { name: ru.login.signIn }).click();
  await expect(page.getByTestId('login-error')).toBeVisible();
  await expectNoViolations(page);
});

test('login screen with a notice after a sign-out', async ({ page }) => {
  await useMemoryStorage(page, { signedOut: true });
  await page.addInitScript(() => {
    sessionStorage.setItem('kalendar-login-notice', 'cacheKept');
  });
  await page.goto('./');
  await expect(page.getByTestId('login-notice')).toBeVisible();
  await expectNoViolations(page);
});

test('«Нет доступа» screen', async ({ page }) => {
  await useMemoryStorage(page, { notMember: true });
  await page.goto('./');
  await expect(page.getByTestId('no-access')).toBeVisible();
  await expectNoViolations(page);
});

test('main screen offline, with the banner', async ({ page }) => {
  await openWithSeed(page);
  await page.context().setOffline(true);
  await expect(page.getByTestId('offline-banner')).toBeVisible();
  await expectNoViolations(page);
});

test('invalid data screen', async ({ page }) => {
  await useMemoryStorage(page, {
    documents: { main: { revision: 1, countryOrder: [] }, countries: {}, logos: {}, users: {} },
  });
  await page.goto('./');
  await expect(page.getByTestId('invalid-screen')).toBeVisible();
  await expectNoViolations(page);
});

test('main screen with the calendar and the event list', async ({ page }) => {
  await openWithSeed(page);
  await expectNoViolations(page);
});

test('main screen with the warnings panel', async ({ page }) => {
  await openWithSeed(page);
  // The seed has holidays for 2026–2028 only; 2030 shows «Нет праздников на год».
  await page.getByRole('spinbutton').fill('2030');
  await expect(page.getByTestId('warnings')).toBeVisible();
  await expectNoViolations(page);
});

test('event dialog (new and edit) and the delete toast', async ({ page }) => {
  await openWithSeed(page);
  await page.getByRole('button', { name: ru.editing.newEvent }).click();
  await expect(page.getByTestId('event-dialog')).toBeVisible();
  await expectNoViolations(page);
  await page.keyboard.press('Escape');

  await clickDay(page, '2027-03-17');
  await expect(page.getByTestId('event-dialog')).toBeVisible();
  await expectNoViolations(page);
  await page.getByTestId('event-dialog').getByRole('button', { name: ru.common.delete }).click();
  await expect(page.getByTestId('delete-toast')).toBeVisible();
  await expectNoViolations(page);
});

test('catalogue: every tab, the exhibition form and the name form', async ({ page }) => {
  await openWithSeed(page);
  await page.getByRole('button', { name: ru.editing.catalogue }).click();
  const dialog = page.getByTestId('catalogue-dialog');
  await expect(dialog).toBeVisible();
  await expectNoViolations(page);
  await dialog.getByRole('button', { name: ru.catalogue.addExhibition }).click();
  await expect(page.getByRole('heading', { name: ru.catalogue.newExhibition })).toBeVisible();
  await expectNoViolations(page);
  await page.keyboard.press('Escape');
  await dialog.getByRole('tab', { name: ru.catalogue.countriesTab }).click();
  await expectNoViolations(page);

  // Directions and groups, empty and with entries (M7).
  for (const [tab, add, testId] of [
    [ru.catalogue.directionsTab, ru.catalogue.addDirection, 'direction-form'],
    [ru.catalogue.groupsTab, ru.catalogue.addGroup, 'group-form'],
  ] as const) {
    await dialog.getByRole('tab', { name: tab }).click();
    await expectNoViolations(page);
    for (const name of ['Первое', 'Второе']) {
      await dialog.getByRole('button', { name: add }).click();
      const form = page.getByTestId(testId);
      await expect(form).toBeVisible();
      if (name === 'Первое') await expectNoViolations(page);
      await form.getByLabel(ru.catalogue.name).fill(name);
      await form.getByRole('button', { name: ru.common.save }).click();
      await expect(form).toBeHidden();
    }
    await expectNoViolations(page);
  }
  await dialog.getByRole('tab', { name: ru.catalogue.exhibitionsTab }).click();
  await dialog.getByRole('button', { name: `${ru.common.edit}: ТрансРоссия` }).click();
  await expect(page.getByTestId('exhibition-form')).toBeVisible();
  await expectNoViolations(page);
});

test('logo import report with every section', async ({ page }) => {
  await openWithSeed(page);
  await page.getByRole('button', { name: ru.editing.catalogue }).click();
  const logo = (fill: string) =>
    new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 1"><rect width="3" height="1" fill="${fill}"/></svg>`,
    );
  const input = page.getByTestId('logo-zip-input');
  const pick = (files: Record<string, Uint8Array>) =>
    input.setInputFiles({
      name: 'logos.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipSync(files)),
    });
  await pick({ 'ТрансРоссия.svg': logo('#b3a7e0') });
  await page.getByRole('button', { name: ru.logoImport.apply }).click();
  await pick({
    'ТрансРоссия.svg': logo('#93c5e6'),
    'CeMAT Asia.svg': logo('#cde8c8'),
    'Никто.svg': logo('#000000'),
    'ЛогистикаЭкспо.svg': logo('#f7e8a4'),
    'a/ЛогистикаЭкспо.svg': logo('#f7e8a4'),
    'TransLogistica.png': new TextEncoder().encode('broken'),
    'readme.txt': new TextEncoder().encode('x'),
  });
  const report = page.getByTestId('logo-import-dialog');
  for (const id of [
    'additions',
    'replacements',
    'not-found',
    'duplicates',
    'unreadable',
    'without',
  ]) {
    await expect(report.getByTestId(`logo-${id}`)).toBeVisible();
  }
  await expectNoViolations(page);
});

test('layers panel and the active-filter chip', async ({ page }) => {
  await openWithSeed(page);
  await page.getByRole('button', { name: ru.layers.open, exact: true }).click();
  const panel = page.getByTestId('layers-panel');
  await expect(panel).toBeVisible();
  await expectNoViolations(page);
  await panel.getByRole('checkbox', { name: 'Москва' }).check();
  await expect(page.getByTestId('layers-chip')).toBeVisible();
  await expectNoViolations(page);
});

test('settings dialog with the custom colour picker open', async ({ page }) => {
  await openWithSeed(page);
  await page.getByRole('button', { name: ru.settings.open }).click();
  const dialog = page.getByTestId('settings-dialog');
  await expect(dialog).toBeVisible();
  await expectNoViolations(page);
  await dialog.getByRole('radio', { name: ru.settings.tintCustom }).check();
  await dialog.getByRole('button', { name: ru.colorPicker.more }).click();
  await expect(dialog.getByTestId('custom-color')).toBeVisible();
  await expectNoViolations(page);
});

test('holidays and data dialogs', async ({ page }) => {
  await openWithSeed(page);
  await page.getByRole('button', { name: ru.editing.holidays }).click();
  await expect(page.getByTestId('holidays-dialog')).toBeVisible();
  await expectNoViolations(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: ru.data.open }).click();
  await expect(page.getByTestId('data-dialog')).toBeVisible();
  await expectNoViolations(page);
});
