// CI guard for a pull request from release/X.Y into main (README, "CI and deployment"). Every push
// to main goes live, so the branch may merge only at its release: package.json must hold a final
// version X.Y.Z of that line, never a pre-release such as 2.0.0-rc.1.
//
//   GITHUB_HEAD_REF=release/2.0 node scripts/releaseGuard.ts
import { readFileSync } from 'node:fs';

/** Why the merge must not happen, or null when it may. */
export function releaseGuardError(headRef: string, version: string): string | null {
  const line = /^release\/(\d+\.\d+)$/.exec(headRef)?.[1];
  if (line === undefined) {
    return `${headRef} is not a release branch named release/X.Y`;
  }
  if (!version.startsWith(`${line}.`)) {
    return `${headRef} may merge into main only at its release: package.json version is ${version}, expected ${line}.Z`;
  }
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    return `${headRef} may merge into main only with a final version ${line}.Z, not ${version}`;
  }
  return null;
}

if (import.meta.main) {
  const headRef = process.env.GITHUB_HEAD_REF ?? '';
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const error = releaseGuardError(headRef, version);
  if (error !== null) {
    console.log(`::error::${error}`);
    process.exit(1);
  }
  console.log(`Release ${version} from ${headRef}`);
}
