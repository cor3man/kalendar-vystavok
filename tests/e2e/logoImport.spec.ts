// SPEC 7.2 M8: import a ZIP of logos, check the report, apply, undo in one step; cancel changes
// nothing; unreadable and too large archives; CP866 names (Windows Explorer); SVG logos with
// scripts never run (5.12).
import { readFile, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { ru } from '../../src/i18n/ru.ts';
import { collectErrors, openWithSeed } from './helpers.ts';

test.use({ viewport: { width: 1280, height: 1100 } });

const t = ru.logoImport;

/** A valid w × h PNG of one colour. */
function png(w: number, h: number, shade: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, shade)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const svg = (fill: string, extra = '') =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"${extra}><rect width="120" height="40" fill="${fill}"/></svg>`,
  );

/** An SVG that would set window.__pwned if it ever ran as markup. */
const EVIL_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" onload="window.__pwned=1">' +
    '<script>window.__pwned=2</script><rect width="120" height="40" fill="#e68fa8"/>' +
    '<image href="x" onerror="window.__pwned=3"/></svg>',
);

function zip(files: Record<string, Uint8Array>): Buffer {
  return Buffer.from(zipSync(files));
}

/** A JPEG made by the browser's canvas. */
async function jpeg(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 60;
    c.height = 20;
    const ctx = c.getContext('2d');
    if (ctx !== null) {
      ctx.fillStyle = '#93c5e6';
      ctx.fillRect(0, 0, 60, 20);
    }
    return c.toDataURL('image/jpeg').split(',')[1] ?? '';
  });
  return Buffer.from(base64, 'base64');
}

async function openCatalogue(page: Page) {
  await page.getByRole('button', { name: ru.editing.catalogue }).click();
  return page.getByTestId('catalogue-dialog');
}

async function pickZip(page: Page, buffer: Buffer, name = 'logos.zip') {
  await page
    .getByTestId('logo-zip-input')
    .setInputFiles({ name, mimeType: 'application/zip', buffer });
}

const row = (page: Page, name: string) =>
  page
    .getByTestId('exhibition-table')
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name, exact: true }) });

async function logoCount(page: Page): Promise<number> {
  return page.getByTestId('exhibition-table').locator('tbody img').count();
}

test('imports logos from a ZIP after the report, and undoes them in one step', async ({ page }) => {
  const errors = collectErrors(page);
  await openWithSeed(page);
  const archive = zip({
    'ТрансРоссия.png': png(120, 40, 0xb3),
    'logos/transport  LOGISTIC.svg': svg('#93c5e6'),
    'TransLogistica.jpg': await jpeg(page),
    'ЛогистикаЭкспо.png': png(30, 10, 0x40),
    'другие/ЛогистикаЭкспо.svg': svg('#000000'),
    'CeMAT Asia.png': Buffer.from('not a png at all'),
    'Неизвестная выставка.png': png(10, 10, 0),
    'readme.txt': Buffer.from('hello'),
    '__MACOSX/._ТрансРоссия.png': Buffer.from('mac'),
  });
  await openCatalogue(page);
  expect(await logoCount(page)).toBe(0);
  await pickZip(page, archive);

  const report = page.getByTestId('logo-import-dialog');
  await expect(report).toBeVisible();
  const additions = report.getByTestId('logo-additions');
  await expect(additions.getByRole('listitem')).toHaveCount(3);
  await expect(additions).toContainText('ТрансРоссия');
  await expect(additions).toContainText('Transport logistic');
  await expect(additions.getByRole('listitem').filter({ hasText: 'TransLogistica' })).toContainText(
    t.jpgNote,
  );
  await expect(additions.getByRole('img')).toHaveCount(3);
  await expect(report.getByTestId('logo-replacements')).toHaveCount(0);
  await expect(report.getByTestId('logo-not-found')).toContainText('Неизвестная выставка.png');
  await expect(report.getByTestId('logo-duplicates')).toContainText(
    'ЛогистикаЭкспо: другие/ЛогистикаЭкспо.svg, ЛогистикаЭкспо.png',
  );
  await expect(report.getByTestId('logo-unreadable')).toContainText(`CeMAT Asia.png — ${t.broken}`);
  const without = report.getByTestId('logo-without');
  await expect(without).toContainText('ЛогистикаЭкспо');
  await expect(without).toContainText('CeMAT Asia');
  await expect(without).not.toContainText('ТрансРоссия');
  await expect(report).toContainText(t.skipped(2));

  await report.getByRole('button', { name: t.apply }).click();
  await expect(report).toBeHidden();
  for (const name of ['ТрансРоссия', 'Transport logistic', 'TransLogistica']) {
    await expect(row(page, name).getByRole('img')).toBeVisible();
  }
  expect(await logoCount(page)).toBe(3);

  // One undo step takes all three back.
  await page.getByTestId('catalogue-dialog').getByRole('button', { name: ru.common.close }).click();
  await page.keyboard.press('Control+z');
  await openCatalogue(page);
  expect(await logoCount(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('shows old and new logos for a replacement; «Отмена» changes nothing', async ({ page }) => {
  await openWithSeed(page);
  await openCatalogue(page);
  await pickZip(page, zip({ 'ТрансРоссия.png': png(120, 40, 0xb3) }));
  const report = page.getByTestId('logo-import-dialog');
  await report.getByRole('button', { name: t.apply }).click();
  const before = await row(page, 'ТрансРоссия').getByRole('img').getAttribute('src');

  await pickZip(page, zip({ 'трансроссия.svg': svg('#e68fa8') }));
  const replacements = report.getByTestId('logo-replacements');
  await expect(replacements.getByRole('img')).toHaveCount(2);
  await expect(
    replacements.getByRole('img', { name: `${t.oldLogo}: ТрансРоссия` }),
  ).toHaveAttribute('src', before ?? '');
  await expect(
    replacements.getByRole('img', { name: `${t.newLogo}: ТрансРоссия` }),
  ).toHaveAttribute('src', /^data:image\/svg\+xml/);
  await report.getByRole('button', { name: ru.common.cancel }).click();
  await expect(report).toBeHidden();
  await expect(row(page, 'ТрансРоссия').getByRole('img')).toHaveAttribute('src', before ?? '');
});

test('offers only «Закрыть» when nothing matches', async ({ page }) => {
  await openWithSeed(page);
  await openCatalogue(page);
  await pickZip(page, zip({ 'Никто.png': png(10, 10, 0), 'x.txt': Buffer.from('x') }));
  const report = page.getByTestId('logo-import-dialog');
  await expect(report).toContainText(t.nothingMatched);
  await expect(report.getByRole('button', { name: t.apply })).toHaveCount(0);
  await expect(report.getByRole('button', { name: ru.common.cancel })).toHaveCount(0);
  await report.getByRole('button', { name: ru.common.close }).click();
  await expect(report).toBeHidden();
  expect(await logoCount(page)).toBe(0);
});

test('an unreadable or too large archive changes nothing', async ({ page }, testInfo) => {
  await openWithSeed(page);
  const catalogue = await openCatalogue(page);
  await pickZip(page, Buffer.from('this is not a zip file'));
  await expect(catalogue.getByRole('alert')).toHaveText(t.archiveUnreadable);
  await expect(page.getByTestId('logo-import-dialog')).toHaveCount(0);

  // Playwright cannot pass a buffer over 50 MB, so the large archive is a file.
  const big = testInfo.outputPath('big.zip');
  await writeFile(big, Buffer.alloc(50 * 1024 * 1024 + 1));
  await page.getByTestId('logo-zip-input').setInputFiles(big);
  await expect(catalogue.getByRole('alert')).toHaveText(t.archiveTooLarge);
  await expect(page.getByTestId('logo-import-dialog')).toHaveCount(0);
  expect(await logoCount(page)).toBe(0);
});

test('matches Russian names of a ZIP made by Windows Explorer (CP866)', async ({ page }) => {
  await openWithSeed(page);
  await openCatalogue(page);
  await pickZip(page, await readFile('tests/fixtures/zip/cp866.zip'), 'cp866.zip');
  const additions = page.getByTestId('logo-import-dialog').getByTestId('logo-additions');
  for (const name of ['ТрансРоссия', 'ЛогистикаЭкспо', 'Транспорт России']) {
    await expect(additions).toContainText(name);
  }
  await expect(page.getByTestId('logo-not-found')).toContainText('Неизвестная выставка.png');
});

test('an SVG logo with scripts never runs, from the ZIP or the single upload', async ({ page }) => {
  const errors = collectErrors(page);
  await openWithSeed(page);
  const catalogue = await openCatalogue(page);
  await pickZip(page, zip({ 'ТрансРоссия.svg': EVIL_SVG }));
  await page.getByTestId('logo-import-dialog').getByRole('button', { name: t.apply }).click();
  await expect(row(page, 'ТрансРоссия').getByRole('img')).toBeVisible();

  await catalogue.getByRole('button', { name: `${ru.common.edit}: Transport logistic` }).click();
  const form = page.getByTestId('exhibition-form');
  await form
    .getByTestId('logo-file')
    .setInputFiles({ name: 'evil.svg', mimeType: 'image/svg+xml', buffer: EVIL_SVG });
  await expect(form.getByTestId('logo-file-preview')).toBeVisible();
  await form.getByRole('button', { name: ru.common.save }).click();
  await expect(row(page, 'Transport logistic').getByRole('img')).toBeVisible();
  await catalogue.getByRole('button', { name: ru.common.close }).click();

  // Preview and PDF draw the logos; nothing in them may run.
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: ru.pdf.download }).click();
  await downloading;
  expect(await page.evaluate(() => (window as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(errors).toEqual([]);

  // Control: the same SVG inserted as markup does run, so the check above is meaningful.
  await page.evaluate((text) => {
    const div = document.createElement('div');
    div.innerHTML = text;
    document.body.append(div);
  }, EVIL_SVG.toString('utf8'));
  await expect
    .poll(() => page.evaluate(() => (window as { __pwned?: number }).__pwned))
    .toBeDefined();
});
