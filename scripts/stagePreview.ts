// Stages the production build for the Firebase Hosting preview channel (docs/RELEASE_2.0.md):
// copies dist/ to dist-preview/kalendar-vystavok/, so the preview serves the very build GitHub
// Pages would, under the same base path. firebase.json redirects / there.
//
//   node scripts/stagePreview.ts           refuses unless on release/2.0 with a clean tree
//   node scripts/stagePreview.ts --local   no git checks: for the local hosting emulator only
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** The only branch whose build may go to the preview of the real project. */
export const PREVIEW_BRANCH = 'release/2.0';
export const BASE_DIR = 'kalendar-vystavok';

/** Why the working copy must not be deployed, or null when it may. */
export function previewRefusal(branch: string, status: string): string | null {
  if (branch !== PREVIEW_BRANCH) {
    return `The preview is built from ${PREVIEW_BRANCH} only; this is ${branch || 'a detached HEAD'}.`;
  }
  if (status.trim() !== '') {
    return 'The working tree has uncommitted changes: commit or stash them, so the preview is a commit.';
  }
  return null;
}

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' });
}

function main(argv: readonly string[]): void {
  if (!argv.includes('--local')) {
    const refusal = previewRefusal(
      git(['rev-parse', '--abbrev-ref', 'HEAD'])
        .trim()
        .replace(/^HEAD$/, ''),
      git(['status', '--porcelain']),
    );
    if (refusal !== null) throw new Error(refusal);
  }
  if (!existsSync(join('dist', 'index.html'))) throw new Error('No dist/: run `npm run build`.');
  rmSync('dist-preview', { recursive: true, force: true });
  cpSync('dist', join('dist-preview', BASE_DIR), { recursive: true });
  console.log(`Staged dist/ in dist-preview/${BASE_DIR}/`);
}

if (import.meta.main) {
  try {
    main(process.argv);
  } catch (error: unknown) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
