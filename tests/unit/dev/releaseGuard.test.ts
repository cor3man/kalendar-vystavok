// CI guard for pull requests from release/X.Y into main (README, "CI and deployment"): every push
// to main goes live, so a release branch may merge only with its final version.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { releaseGuardError } from '../../../scripts/releaseGuard.ts';

describe('release guard', () => {
  it('accepts the final version of the release branch', () => {
    expect(releaseGuardError('release/2.0', '2.0.0')).toBeNull();
    expect(releaseGuardError('release/2.0', '2.0.1')).toBeNull();
    expect(releaseGuardError('release/2.10', '2.10.3')).toBeNull();
  });

  it('refuses a pre-release, so 2.0.0-rc.1 never reaches main', () => {
    expect(releaseGuardError('release/2.0', '2.0.0-rc.1')).toContain('final version');
    expect(releaseGuardError('release/2.0', '2.0.0+build.5')).toContain('final version');
  });

  it('refuses another line or the 1.x version still on the branch', () => {
    expect(releaseGuardError('release/2.0', '1.4.0')).toContain('2.0.');
    expect(releaseGuardError('release/2.0', '2.1.0')).toContain('2.0.');
    expect(releaseGuardError('release/2.0', '2.00.0')).toContain('2.0.');
    expect(releaseGuardError('release/2.1', '2.10.0')).toContain('2.1.');
  });

  it('refuses a release branch that is not named release/X.Y', () => {
    expect(releaseGuardError('release/2', '2.0.0')).toContain('release/X.Y');
    expect(releaseGuardError('release/2.0.1', '2.0.1')).toContain('release/X.Y');
  });

  it('runs in CI for pull requests from release/* into main', () => {
    const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
    expect(ci).toContain('node scripts/releaseGuard.ts');
    expect(ci).toContain("github.base_ref == 'main' && startsWith(github.head_ref, 'release/')");
  });
});
