// SPEC 5.12 / 4.1: logos and flags (SVG included) are only ever drawn through <img>, SVG <image>
// or a canvas, never inserted as markup, so a <script> inside an imported SVG can never run.
// This guards the rule for all of src/: no API that turns a string into DOM is used.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../../src/', import.meta.url));

const FORBIDDEN = [
  'dangerouslySetInnerHTML',
  'innerHTML',
  'outerHTML',
  'insertAdjacentHTML',
  'DOMParser',
  'createContextualFragment',
  'document.write',
  'srcdoc',
  '<object',
  '<embed',
  '<iframe',
  'foreignObject',
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('no markup insertion in src/', () => {
  const files = sourceFiles(SRC);

  it('finds the sources', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it.each(FORBIDDEN)('never uses %s', (api) => {
    const users = files.filter((f) => readFileSync(f, 'utf8').includes(api));
    expect(users).toEqual([]);
  });
});
