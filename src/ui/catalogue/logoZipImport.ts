// Reads a picked ZIP of logos into the report of SPEC 5.12. Nothing changes here; the dialog
// applies the report through the store. The ZIP reader (with fflate) is loaded on demand.
import {
  buildReport,
  classifyEntry,
  matchFiles,
  type DecodedLogo,
  type LogoFile,
  type LogoReport,
} from '../../domain/logoImport.ts';
import type { Exhibition } from '../../domain/types.ts';
import { importImage, LOGO_LIMIT } from '../common/imageImport.ts';

/** SPEC 5.12: the picked archive may be at most 50 MB. */
export const MAX_ZIP_BYTES = 50 * 1024 * 1024;

export type LogoZipResult =
  { ok: true; report: LogoReport } | { ok: false; error: 'archiveTooLarge' | 'archiveUnreadable' };

const MIME: Record<LogoFile['kind'], string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
};

/** Lets the page repaint between entries of a large archive. */
function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function readLogoZip(
  file: File,
  exhibitions: readonly Exhibition[],
): Promise<LogoZipResult> {
  if (file.size > MAX_ZIP_BYTES) return { ok: false, error: 'archiveTooLarge' };
  const { ZipError, ZipReader } = await import('../../import/zip.ts');
  try {
    const reader = new ZipReader(new Uint8Array(await file.arrayBuffer()));
    const entries = new Map(reader.entries.map((e) => [e.name, e]));
    const files: LogoFile[] = [];
    let skipped = 0;
    for (const e of reader.entries) {
      const c = classifyEntry(e.name);
      if (c.kind === 'image') files.push(c.file);
      else if (c.kind === 'skipped') skipped++;
    }
    const plan = matchFiles(exhibitions, files);
    const decoded = new Map<string, DecodedLogo>();
    for (const { file: logo } of plan.matched) {
      const entry = entries.get(logo.path);
      if (entry === undefined) continue;
      const data = reader.read(entry);
      if (!data.ok) {
        decoded.set(logo.path, data);
        continue;
      }
      const name = logo.path.slice(logo.path.replace(/\\/g, '/').lastIndexOf('/') + 1);
      const image = await importImage(
        new File([data.bytes], name, { type: MIME[logo.kind] }),
        LOGO_LIMIT,
      );
      decoded.set(logo.path, image);
      await yieldToBrowser();
    }
    return { ok: true, report: buildReport({ exhibitions }, plan, decoded, skipped) };
  } catch (e) {
    if (e instanceof ZipError) return { ok: false, error: 'archiveUnreadable' };
    throw e;
  }
}
