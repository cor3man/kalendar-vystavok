// Logo import from a ZIP (SPEC 5.12): which archive entries are read, how file names match
// exhibitions, the report shown before anything changes, and applying it. Pure TS: the archive
// reading and the image decoding happen in the UI layer and are passed in.
import { foldName } from './names.ts';
import type { DataFile, Exhibition, Id, ImageData } from './types.ts';

export type LogoFileKind = 'png' | 'svg' | 'jpg';

/** An image entry of the archive. `path` is the full entry name, `baseName` has no folder or extension. */
export interface LogoFile {
  path: string;
  baseName: string;
  kind: LogoFileKind;
}

export type EntryClass =
  { kind: 'directory' } | { kind: 'skipped' } | { kind: 'image'; file: LogoFile };

const KINDS: Readonly<Record<string, LogoFileKind>> = {
  png: 'png',
  svg: 'svg',
  jpg: 'jpg',
  jpeg: 'jpg',
};

/**
 * SPEC 5.12: `.png`, `.svg`, `.jpg` and `.jpeg` (any case) at any depth are read; `__MACOSX/`
 * entries, names starting with "." and every other type are skipped. Directories are not files.
 */
export function classifyEntry(path: string): EntryClass {
  const segments = path.replace(/\\/g, '/').split('/');
  const name = segments[segments.length - 1] ?? '';
  if (name === '') return { kind: 'directory' };
  if (segments.includes('__MACOSX') || name.startsWith('.')) return { kind: 'skipped' };
  const dot = name.lastIndexOf('.');
  const kind = dot <= 0 ? undefined : KINDS[name.slice(dot + 1).toLowerCase()];
  if (kind === undefined) return { kind: 'skipped' };
  return { kind: 'image', file: { path, baseName: name.slice(0, dot), kind } };
}

export interface MatchPlan {
  /** Exactly one file for the exhibition: to be decoded. */
  matched: { file: LogoFile; exhibitionId: Id }[];
  notFound: LogoFile[];
  /** The file name fits several exhibitions (names equal only under the folding). */
  ambiguous: { file: LogoFile; exhibitionIds: Id[] }[];
  /** Several files for one exhibition: all of them are skipped. */
  duplicates: { exhibitionId: Id; files: LogoFile[] }[];
}

/** SPEC 5.12 matching: the file's base name against each exhibition's full name, folded. */
export function matchFiles(
  exhibitions: readonly Exhibition[],
  files: readonly LogoFile[],
): MatchPlan {
  const byName = new Map<string, Id[]>();
  for (const x of exhibitions) {
    const key = foldName(x.name);
    byName.set(key, [...(byName.get(key) ?? []), x.id]);
  }
  const plan: MatchPlan = { matched: [], notFound: [], ambiguous: [], duplicates: [] };
  const perExhibition = new Map<Id, LogoFile[]>();
  for (const file of files) {
    const ids = byName.get(foldName(file.baseName)) ?? [];
    const [only] = ids;
    if (only === undefined) plan.notFound.push(file);
    else if (ids.length > 1) plan.ambiguous.push({ file, exhibitionIds: ids });
    else perExhibition.set(only, [...(perExhibition.get(only) ?? []), file]);
  }
  for (const [exhibitionId, list] of perExhibition) {
    const [first] = list;
    if (list.length > 1) plan.duplicates.push({ exhibitionId, files: list });
    else if (first !== undefined) plan.matched.push({ file: first, exhibitionId });
  }
  return plan;
}

/** Why a matched file could not be used. */
export type LogoReadError = 'tooLarge' | 'unreadable';

export type DecodedLogo = { ok: true; image: ImageData } | { ok: false; error: LogoReadError };

export interface LogoChange {
  exhibitionId: Id;
  exhibitionName: string;
  file: LogoFile;
  image: ImageData;
}

export interface LogoReport {
  additions: LogoChange[];
  replacements: (LogoChange & { oldImage: ImageData })[];
  notFound: LogoFile[];
  ambiguous: { file: LogoFile; exhibitionNames: string[] }[];
  duplicates: { exhibitionName: string; files: LogoFile[] }[];
  unreadable: { file: LogoFile; error: LogoReadError }[];
  /** Exhibitions that will still have no logo after applying, by name. */
  withoutLogo: string[];
  /** Entries that were not read at all (other types, `__MACOSX/`, hidden names). */
  skipped: number;
}

const byRuName = (a: string, b: string) => a.localeCompare(b, 'ru');
const byPath = (a: LogoFile, b: LogoFile) => a.path.localeCompare(b.path, 'ru');

/**
 * The report of SPEC 5.12. `decoded` holds the result for each matched file's path; a matched
 * file without a result counts as unreadable.
 */
export function buildReport(
  data: { exhibitions: readonly Exhibition[] },
  plan: MatchPlan,
  decoded: ReadonlyMap<string, DecodedLogo>,
  skipped: number,
): LogoReport {
  const exhibitions = new Map(data.exhibitions.map((x) => [x.id, x]));
  const nameOf = (id: Id) => exhibitions.get(id)?.name ?? '';
  const report: LogoReport = {
    additions: [],
    replacements: [],
    notFound: [...plan.notFound].sort(byPath),
    ambiguous: plan.ambiguous
      .map(({ file, exhibitionIds }) => ({
        file,
        exhibitionNames: exhibitionIds.map(nameOf).sort(byRuName),
      }))
      .sort((a, b) => byPath(a.file, b.file)),
    duplicates: plan.duplicates
      .map(({ exhibitionId, files }) => ({
        exhibitionName: nameOf(exhibitionId),
        files: [...files].sort(byPath),
      }))
      .sort((a, b) => byRuName(a.exhibitionName, b.exhibitionName)),
    unreadable: [],
    withoutLogo: [],
    skipped,
  };
  const getting = new Set<Id>();
  for (const { file, exhibitionId } of plan.matched) {
    const x = exhibitions.get(exhibitionId);
    if (x === undefined) continue;
    const result = decoded.get(file.path) ?? { ok: false, error: 'unreadable' };
    if (!result.ok) {
      report.unreadable.push({ file, error: result.error });
      continue;
    }
    getting.add(x.id);
    const change: LogoChange = {
      exhibitionId: x.id,
      exhibitionName: x.name,
      file,
      image: result.image,
    };
    if (x.logo === null) report.additions.push(change);
    else report.replacements.push({ ...change, oldImage: x.logo });
  }
  const byExhibition = (a: LogoChange, b: LogoChange) =>
    byRuName(a.exhibitionName, b.exhibitionName);
  report.additions.sort(byExhibition);
  report.replacements.sort(byExhibition);
  report.unreadable.sort((a, b) => byPath(a.file, b.file));
  report.withoutLogo = data.exhibitions
    .filter((x) => x.logo === null && !getting.has(x.id))
    .map((x) => x.name)
    .sort(byRuName);
  return report;
}

/** The logos «Применить» sets: additions and replacements. */
export function reportLogos(report: LogoReport): Map<Id, ImageData> {
  return new Map(
    [...report.additions, ...report.replacements].map((c) => [c.exhibitionId, c.image]),
  );
}

/** Sets the given logos; unknown ids are ignored and an empty map returns the same data. */
export function applyLogos(data: DataFile, logos: ReadonlyMap<Id, ImageData>): DataFile {
  if (!data.exhibitions.some((x) => logos.has(x.id))) return data;
  return {
    ...data,
    exhibitions: data.exhibitions.map((x) => {
      const logo = logos.get(x.id);
      return logo === undefined ? x : { ...x, logo };
    }),
  };
}
