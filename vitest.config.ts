import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Show console output of passing tests too: the performance test logs its measured times.
    silent: false,
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], environment: 'node' },
      },
      {
        // Emulator tests (SPEC 7.2): only through `npm run test:firebase`, which starts the
        // Firebase Emulator Suite with the demo project.
        extends: true,
        test: {
          name: 'firebase',
          include: ['tests/firebase/**/*.test.ts'],
          environment: 'node',
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**', 'src/layout/**', 'src/storage/**', 'src/import/**'],
      // The Firestore adapter is covered by the emulator tests (SPEC 7.2).
      exclude: ['src/storage/fsAccessStorage.ts', 'src/storage/firestoreStorage.ts'],
      // SPEC 7.2: at least 90 % of lines covered in domain, layout and storage.
      thresholds: { lines: 90 },
    },
  },
});
