import { describe, expect, it } from 'vitest';
import {
  applyLogos,
  buildReport,
  classifyEntry,
  matchFiles,
  reportLogos,
  type DecodedLogo,
  type LogoFile,
} from '../../../src/domain/logoImport.ts';
import type { DataFile, Exhibition, ImageData } from '../../../src/domain/types.ts';
import { parseDataFile, serializeDataFile } from '../../../src/storage/schema.ts';
import fixture from '../../fixtures/v3-minimal.json' with { type: 'json' };

const PNG_A: ImageData = { dataUrl: 'data:image/png;base64,AAAA', width: 10, height: 5 };
const PNG_B: ImageData = { dataUrl: 'data:image/png;base64,BBBB', width: 20, height: 10 };

function exhibition(id: string, name: string, logo: ImageData | null = null): Exhibition {
  return {
    id,
    name,
    shortName: name,
    logo,
    defaultCity: '',
    defaultCountryId: null,
    defaultColor: '#D2D2D2',
    directionId: null,
    groupIds: [],
  };
}

function file(path: string): LogoFile {
  const c = classifyEntry(path);
  if (c.kind !== 'image') throw new Error(`not an image: ${path}`);
  return c.file;
}

describe('classifyEntry (SPEC 5.12)', () => {
  it('reads png, svg, jpg and jpeg at any depth, any case', () => {
    expect(classifyEntry('ТрансРоссия.png')).toEqual({
      kind: 'image',
      file: { path: 'ТрансРоссия.png', baseName: 'ТрансРоссия', kind: 'png' },
    });
    expect(classifyEntry('logos/2027/CeMAT Asia.SVG')).toMatchObject({
      file: { baseName: 'CeMAT Asia', kind: 'svg' },
    });
    expect(classifyEntry('a/b.JPG')).toMatchObject({ file: { kind: 'jpg' } });
    expect(classifyEntry('a\\b\\c.jpeg')).toMatchObject({ file: { baseName: 'c', kind: 'jpg' } });
    expect(classifyEntry('x.v2.png')).toMatchObject({ file: { baseName: 'x.v2' } });
  });

  it('skips __MACOSX, hidden names and other types; directories are not files', () => {
    expect(classifyEntry('__MACOSX/._logo.png')).toEqual({ kind: 'skipped' });
    expect(classifyEntry('logos/__MACOSX/logo.png')).toEqual({ kind: 'skipped' });
    expect(classifyEntry('.DS_Store')).toEqual({ kind: 'skipped' });
    expect(classifyEntry('a/.png')).toEqual({ kind: 'skipped' });
    expect(classifyEntry('readme.txt')).toEqual({ kind: 'skipped' });
    expect(classifyEntry('logo.gif')).toEqual({ kind: 'skipped' });
    expect(classifyEntry('noextension')).toEqual({ kind: 'skipped' });
    expect(classifyEntry('logos/')).toEqual({ kind: 'directory' });
  });
});

describe('matchFiles', () => {
  const list = [
    exhibition('tr', 'ТрансРоссия'),
    exhibition('tl', 'Transport  logistic'),
    exhibition('yo', 'Ёлка Экспо'),
  ];

  it('matches the full name ignoring case, whitespace runs, ё / е and folders', () => {
    const plan = matchFiles(list, [
      file('logos/трансроссия.png'),
      file('TRANSPORT LOGISTIC .svg'),
      file('deep/dir/елка  экспо.jpg'),
    ]);
    expect(plan.matched.map((m) => m.exhibitionId).sort()).toEqual(['tl', 'tr', 'yo']);
    expect(plan.notFound).toEqual([]);
  });

  it('does not use the short name', () => {
    const short = { ...exhibition('s', 'Транспорт и Логистика форум'), shortName: 'ТиЛ' };
    expect(matchFiles([short], [file('ТиЛ.png')]).notFound).toHaveLength(1);
  });

  it('lists files without an exhibition', () => {
    const plan = matchFiles(list, [file('Unknown Expo.png')]);
    expect(plan.notFound.map((f) => f.path)).toEqual(['Unknown Expo.png']);
  });

  it('skips every file when several match one exhibition', () => {
    const plan = matchFiles(list, [file('a/ТрансРоссия.png'), file('ТрансРоссия.svg')]);
    expect(plan.matched).toEqual([]);
    expect(plan.duplicates).toEqual([
      { exhibitionId: 'tr', files: [file('a/ТрансРоссия.png'), file('ТрансРоссия.svg')] },
    ]);
  });

  it('marks a file that fits several exhibitions as ambiguous', () => {
    const clash = [exhibition('a', 'Ёлка'), exhibition('b', 'Елка')];
    const plan = matchFiles(clash, [file('елка.png')]);
    expect(plan.ambiguous).toEqual([{ file: file('елка.png'), exhibitionIds: ['a', 'b'] }]);
    expect(plan.matched).toEqual([]);
    expect(plan.notFound).toEqual([]);
  });
});

describe('buildReport', () => {
  const data = {
    exhibitions: [
      exhibition('new', 'Новая'),
      exhibition('old', 'Старая', PNG_A),
      exhibition('bad', 'Битая'),
      exhibition('none', 'Без файла'),
      exhibition('dup', 'Дубль'),
    ],
  };
  const files = [
    file('Новая.jpg'),
    file('Старая.png'),
    file('Битая.png'),
    file('Дубль.png'),
    file('x/Дубль.png'),
    file('Чужая.png'),
  ];
  const plan = matchFiles(data.exhibitions, files);
  const decoded = new Map<string, DecodedLogo>([
    ['Новая.jpg', { ok: true, image: PNG_B }],
    ['Старая.png', { ok: true, image: PNG_B }],
    ['Битая.png', { ok: false, error: 'tooLarge' }],
  ]);
  const report = buildReport(data, plan, decoded, 3);

  it('fills every category', () => {
    expect(report.additions).toEqual([
      { exhibitionId: 'new', exhibitionName: 'Новая', file: file('Новая.jpg'), image: PNG_B },
    ]);
    expect(report.additions[0]?.file.kind).toBe('jpg');
    expect(report.replacements).toEqual([
      {
        exhibitionId: 'old',
        exhibitionName: 'Старая',
        file: file('Старая.png'),
        image: PNG_B,
        oldImage: PNG_A,
      },
    ]);
    expect(report.notFound).toEqual([file('Чужая.png')]);
    expect(report.duplicates).toEqual([
      { exhibitionName: 'Дубль', files: [file('Дубль.png'), file('x/Дубль.png')] },
    ]);
    expect(report.unreadable).toEqual([{ file: file('Битая.png'), error: 'tooLarge' }]);
    expect(report.withoutLogo).toEqual(['Без файла', 'Битая', 'Дубль']);
    expect(report.skipped).toBe(3);
  });

  it('names the exhibitions of an ambiguous file', () => {
    const clash = { exhibitions: [exhibition('b', 'Елка'), exhibition('a', 'Ёлка')] };
    const r = buildReport(clash, matchFiles(clash.exhibitions, [file('ёлка.svg')]), new Map(), 0);
    expect(r.ambiguous).toEqual([{ file: file('ёлка.svg'), exhibitionNames: ['Елка', 'Ёлка'] }]);
  });

  it('counts a matched file without a decoding result as unreadable', () => {
    const r = buildReport(data, plan, new Map(), 0);
    expect(r.unreadable.map((u) => u.error)).toEqual(['unreadable', 'unreadable', 'unreadable']);
    expect(reportLogos(r).size).toBe(0);
  });

  it('applies exactly the additions and replacements', () => {
    expect([...reportLogos(report)]).toEqual([
      ['new', PNG_B],
      ['old', PNG_B],
    ]);
  });
});

describe('applyLogos', () => {
  const base = fixture as DataFile;
  const id = base.exhibitions[0]?.id ?? '';

  it('sets the logos and keeps the file valid', () => {
    const after = applyLogos(base, new Map([[id, PNG_A]]));
    expect(after.exhibitions.find((x) => x.id === id)?.logo).toEqual(PNG_A);
    expect(after.exhibitions.filter((x) => x.id !== id)).toEqual(
      base.exhibitions.filter((x) => x.id !== id),
    );
    expect(parseDataFile(serializeDataFile(after)).kind).toBe('ok');
  });

  it('returns the same data for an empty map or unknown ids', () => {
    expect(applyLogos(base, new Map())).toBe(base);
    expect(applyLogos(base, new Map([['missing', PNG_A]]))).toBe(base);
  });
});
