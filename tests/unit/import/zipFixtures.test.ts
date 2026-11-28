// Real archives in tests/fixtures/zip (see the README there): names decode and match the seed.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { classifyEntry, matchFiles, type LogoFile } from '../../../src/domain/logoImport.ts';
import { ZipReader } from '../../../src/import/zip.ts';
import { buildSeed } from '../../../src/storage/seed.ts';

const dir = fileURLToPath(new URL('../../fixtures/zip/', import.meta.url));
const seed = buildSeed({ currentYear: 2027, appVersion: '0.0.0', savedAt: '2027-01-01T00:00:00Z' });

function open(name: string) {
  const reader = new ZipReader(new Uint8Array(readFileSync(dir + name)));
  const files: LogoFile[] = [];
  let skipped = 0;
  for (const e of reader.entries) {
    const c = classifyEntry(e.name);
    if (c.kind === 'image') files.push(c.file);
    if (c.kind === 'skipped') skipped++;
  }
  return { reader, files, skipped };
}

describe('cp866.zip (Russian names without the UTF-8 flag)', () => {
  it('decodes the names, reads every image and matches the seed exhibitions', () => {
    const { reader, files, skipped } = open('cp866.zip');
    expect(reader.entries.map((e) => e.name)).toEqual([
      'ТрансРоссия.png',
      'Логотипы/ЛогистикаЭкспо.svg',
      'Транспорт России.PNG',
      'Неизвестная выставка.png',
      'описание.txt',
    ]);
    expect(skipped).toBe(1);
    for (const e of reader.entries) expect(reader.read(e).ok).toBe(true);
    const plan = matchFiles(seed.exhibitions, files);
    const names = new Map(seed.exhibitions.map((x) => [x.id, x.name]));
    expect(plan.matched.map((m) => names.get(m.exhibitionId)).sort()).toEqual([
      'ЛогистикаЭкспо',
      'ТрансРоссия',
      'Транспорт России',
    ]);
    expect(plan.notFound.map((f) => f.baseName)).toEqual(['Неизвестная выставка']);
  });
});

describe('every fixture archive', () => {
  const zips = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.zip'));

  it.each(zips)('%s: names decode to readable Cyrillic or Latin text', (name) => {
    const { reader } = open(name);
    expect(reader.entries.length).toBeGreaterThan(0);
    for (const e of reader.entries) {
      // A wrong code page shows up as replacement or box-drawing characters.
      expect(e.name).not.toMatch(/[�─-▟]/);
      expect(e.name).toMatch(/^[\p{L}\p{N}\p{P}\p{Zs}/\\$^+=<>`|~-]+$/u);
    }
  });
});
