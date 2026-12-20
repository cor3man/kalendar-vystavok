// The Firebase Hosting preview of release/2.0 (docs/RELEASE_2.0.md): same build and base path as
// GitHub Pages, deployed by hand only from a clean release/2.0.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASE_DIR, PREVIEW_BRANCH, previewRefusal } from '../../../scripts/stagePreview.ts';

interface HostingConfig {
  public: string;
  redirects: { source: string; destination: string; type: number }[];
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

const hosting = (JSON.parse(readFileSync('firebase.json', 'utf8')) as { hosting: HostingConfig })
  .hosting;

function cacheControl(source: string): string | undefined {
  return hosting.headers
    .find((h) => h.source === source)
    ?.headers.find((h) => h.key === 'Cache-Control')?.value;
}

describe('preview staging', () => {
  it('deploys only a clean release/2.0', () => {
    expect(previewRefusal(PREVIEW_BRANCH, '')).toBeNull();
    expect(previewRefusal('main', '')).toContain('release/2.0');
    expect(previewRefusal('', '')).toContain('detached');
    expect(previewRefusal(PREVIEW_BRANCH, ' M src/App.tsx\n')).toContain('uncommitted');
  });

  it('serves the build under the GitHub Pages base path', () => {
    const viteConfig = readFileSync('vite.config.ts', 'utf8');
    expect(viteConfig).toContain(`const base = '/${BASE_DIR}/';`);
    expect(hosting.public).toBe('dist-preview');
    expect(hosting.redirects).toEqual([{ source: '/', destination: `/${BASE_DIR}/`, type: 302 }]);
  });

  it('never caches what decides the app version, so the update banner works', () => {
    for (const source of [`/${BASE_DIR}/`, '**/*.html', '**/sw.js', '**/*.webmanifest']) {
      expect(cacheControl(source), source).toBe('no-cache');
    }
  });
});
