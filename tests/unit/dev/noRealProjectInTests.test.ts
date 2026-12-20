// Tests must never touch the real Firebase project (SPEC Decision 35, 7.2): no test, test config
// or test script names its project id or reads the production env file.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const REAL_PROJECT_ID = 'vlads-calendar';
/** This file itself names the id it looks for. */
const SELF = join('tests', 'unit', 'dev', 'noRealProjectInTests.test.ts');
const CONFIG_FILES = ['vitest.config.ts', 'playwright.config.ts'];
/** Run by hand by Aleks against the real project (README, docs/RELEASE_2.0.md); never by tests. */
const DEPLOY_SCRIPTS = new Set(['deploy:rules', 'deploy:preview']);

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

describe('no test reaches the real Firebase project', () => {
  it('no test file or test config names it or reads .env.production', () => {
    const offenders = [...filesUnder('tests'), ...CONFIG_FILES]
      .filter((path) => /\.(ts|js|json)$/.test(path) && path !== SELF)
      .filter((path) => {
        const text = readFileSync(path, 'utf8');
        return text.includes(REAL_PROJECT_ID) || text.includes('.env.production');
      });
    expect(offenders).toEqual([]);
  });

  it('every test script uses the demo project', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    for (const [name, script] of Object.entries(pkg.scripts)) {
      if (DEPLOY_SCRIPTS.has(name)) continue;
      if (script.includes('firebase ')) expect(script, name).toContain('--project demo-kalendar');
      expect(script, name).not.toContain(REAL_PROJECT_ID);
    }
  });

  it('no test or CI script runs a deploy script', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    const runners = [
      ...Object.entries(pkg.scripts)
        .filter(([name]) => !DEPLOY_SCRIPTS.has(name))
        .map(([, script]) => script),
      ...filesUnder(join('.github', 'workflows')).map((path) => readFileSync(path, 'utf8')),
    ];
    for (const text of runners) {
      for (const name of DEPLOY_SCRIPTS) expect(text).not.toContain(name);
    }
  });

  it('the e2e emulator build reads only the emulator env file', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    // `--mode emulator` loads .env.emulator; config.ts refuses it with a non-demo project id.
    expect(pkg.scripts['build:emulator']).toContain('--mode emulator');
    expect(readFileSync('playwright.config.ts', 'utf8')).toContain('npm run build:emulator');
  });
});
