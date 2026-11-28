// Writes tests/fixtures/zip/cp866.zip: Russian names in CP866 without the UTF-8 flag, as
// Windows Explorer writes them on a Russian-locale PC (SPEC 5.12). Names match the seed data.
// Run: node scripts/makeLogoZipFixtures.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { testPng, testSvg } from '../tests/unit/helpers/testImages.ts';
import { buildZip, cp866 } from '../tests/unit/helpers/zipBuilder.ts';

const dir = fileURLToPath(new URL('../tests/fixtures/zip/', import.meta.url));
mkdirSync(dir, { recursive: true });

const zip = buildZip([
  { name: cp866('ТрансРоссия.png'), data: testPng(120, 40, [0xb3, 0xa7, 0xe0]) },
  { name: cp866('Логотипы/ЛогистикаЭкспо.svg'), data: testSvg('#93C5E6') },
  { name: cp866('Транспорт России.PNG'), data: testPng(90, 30, [0xe4, 0xdf, 0xf6]), method: 0 },
  { name: cp866('Неизвестная выставка.png'), data: testPng(10, 10, [0, 0, 0]) },
  { name: cp866('описание.txt'), data: new TextEncoder().encode('logos') },
]);
writeFileSync(`${dir}cp866.zip`, zip);
console.log(`wrote ${dir}cp866.zip (${String(zip.length)} bytes)`);
