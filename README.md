# Kalendar vystavok

Static web app for keeping a company's exhibition calendar and printing it as an A3 / A4 PDF.
Since v2.0 the data lives in one Firebase project (Cloud Firestore), shared by up to three
allowlisted Google accounts; without a connection the last loaded data stays readable. The full
specification is in [docs/SPEC.md](docs/SPEC.md); the rules for the coding agent are in
[CLAUDE.md](CLAUDE.md). Release 2.0 (preview, cutover, rollback): [docs/RELEASE_2.0.md](docs/RELEASE_2.0.md).

Live build: <https://cor3man.github.io/kalendar-vystavok/>

## Development setup

Requirements: Node.js 26 LTS (see `.nvmrc`), npm, and **Java 25 or newer** for the Firebase
Emulator Suite (`npm run test:firebase`, part of `npm run check`, and `npm run test:e2e`). 25 is
the minimum of firebase-tools 16; it is pinned in `.java-version`, which CI installs, so change it
there and here together.

```sh
npm ci
npx playwright install chromium   # once, for e2e tests
npm run dev                       # http://localhost:5173/kalendar-vystavok/
```

## Scripts

| Script                   | What it does                                           |
| ------------------------ | ------------------------------------------------------ |
| `npm run dev`            | Vite dev server                                        |
| `npm run build`          | Typecheck and production build into `dist/`            |
| `npm run preview`        | Serve `dist/` on port 4173                             |
| `npm test`               | Unit tests (Vitest), `tests/unit/`                     |
| `npm run test:firebase`  | Emulator tests (`tests/firebase/`, demo project)       |
| `npm run test:e2e`       | E2E tests (Playwright, Chromium) inside the emulators  |
| `npm run lint`           | ESLint                                                 |
| `npm run typecheck`      | TypeScript, no emit                                    |
| `npm run format`         | Prettier, write                                        |
| `npm run format:check`   | Prettier, check only (used in CI)                      |
| `npm run check`          | lint, format check, typecheck, unit, emulator tests    |
| `npm run emulators`      | Start the Auth and Firestore emulators (demo project)  |
| `npm run deploy:rules`   | Deploy `firestore.rules` to the real project (Aleks)   |
| `npm run build:preview`  | Build and stage `dist-preview/` for the preview        |
| `npm run deploy:preview` | Deploy the preview channel of the real project (Aleks) |
| `npm run icons`          | Regenerate the app icons from `public/icon.svg`        |

Before every commit: `npm run check` must pass (it stops at the first failing step). Do not pipe
it through `tail` or similar without `set -o pipefail`, or a failure is hidden.

## Firebase (v2.0)

Since v2.0 the data lives in Cloud Firestore and users sign in with Google (SPEC 4.2, 4.8).

- **Config.** `.env.production` holds the web app config of the real project (read by
  `vite build`; not a secret). `.env.emulator` points a `--mode emulator` build at the local
  emulators with the project id `demo-kalendar`; `src/firebase/config.ts` refuses emulator mode
  with any project id that does not start with `demo-`.
- **Tests never touch the real project.** Emulator tests run inside
  `firebase emulators:exec --project demo-kalendar` and refuse to start without
  `FIRESTORE_EMULATOR_HOST`; `tests/unit/dev/noRealProjectInTests.test.ts` fails if a test,
  a test config or a test script names the real project id or `.env.production`.
- **Security rules.** `firestore.rules`: only members (Google sign-in, verified e-mail, an
  `allowlist/{lower-case e-mail}` document) may read and write `data/main`, `countries`, `logos`
  and their own `users/{uid}`; everything else, the allowlist included, is denied. Tests:
  `tests/firebase/rules.test.ts`.
- **Deploying the rules** (by hand, never from CI): `npx firebase login`, then
  `npm run deploy:rules`; check it in the console (docs/RELEASE_2.0.md, section 1).
- **Console set-up (once):** the checklist in docs/RELEASE_2.0.md, section 2: Google on,
  Email/Password off, Authorized domains (`cor3man.github.io`, and the preview domain while it
  exists), `allowlist/<e-mail in lower case>` documents (no fields) for each user.
- **Allowlist.** Adding a user: Firestore → `allowlist` → Add document, ID = the Google e-mail in
  lower case, no fields. Removing: delete the document; that account then sees «Нет доступа». The
  addresses are never in this repo.
- **Emulators.** `npm run emulators` starts Auth and Firestore with `demo-kalendar`; `npx vite
--mode emulator` runs the app against them (the Auth emulator's account picker replaces Google).

### Preview of release/2.0

`npm run deploy:preview` (Aleks, by hand, from a clean `release/2.0`; `scripts/stagePreview.ts`
refuses anything else) builds the app, copies `dist/` to `dist-preview/kalendar-vystavok/` and
deploys it to the Firebase Hosting **preview channel** `preview` of the real project for 30 days.
It is the same build as GitHub Pages under the same base path; `/` redirects there (`firebase.json`,
`hosting`). Its domain must be an authorized domain of Firebase Auth. Firebase Hosting is used only
for this preview (SPEC Decision 22).

Local check of the hosting config without the real project: `npm run build:emulator`, copy
`dist-emulator/` to `dist-preview/kalendar-vystavok/`, then
`npx firebase emulators:start --only auth,firestore,hosting --project demo-kalendar` and open
<http://127.0.0.1:5050/>. (`node scripts/stagePreview.ts --local` stages `dist/` without the git
checks, but `dist/` talks to the real project.)

### Off-site backups

`scripts/backupFirestore.ts` (SPEC 4.9) writes `data.json`, `countries.json`, `logos.json`,
`users.json` (never the allowlist) and an importable `kalendar-data_YYYY-MM-DD.json`. It is run
weekly by a workflow in a **private** backup repo (template `docs/backup-workflow.yml`). It runs
Mondays 03:00 UTC with this repo's newest `v*` tag; a manual run can name another branch or tag
(`ref`), which the first run before `v2.0.0` needs (`release/2.0`). A failed run fails the
workflow and GitHub e-mails the repo owner.

One-time set-up, before the 2.0 release, step by step with checks:
[docs/RELEASE_2.0.md](docs/RELEASE_2.0.md), section 4 (private repo, read-only service account
with Cloud Datastore Viewer, secret `FIREBASE_SERVICE_ACCOUNT`, workflow, first manual run).

Restore: «Данные» → «Импорт» of `kalendar-data_*.json` from the backup repo.

### Testing storage

The app keeps its data in Cloud Firestore behind the `Storage` interface (SPEC 4.2, 6.3). E2E
tests inject the in-memory adapter with an init script:
`window.__KALENDAR_TEST__ = { storage: 'memory' }` (see `tests/e2e/helpers.ts`). It keeps the same
documents as Firestore in `sessionStorage`, so a reload keeps the data; the flag can also start
from given data (`initialData`, `documents`), with nobody signed in (`signedOut`), with an account
that is not allowed (`notMember`), offline (`offline`), or with start-up faults (`failLoads`,
`stall`, `failApp`, `failSignIn`; see `src/vite-env.d.ts`). The app puts the storage and session on
the flag object as `memory` and `session`, so a test can simulate another user's save or a failing
save (see `tests/e2e/storage.spec.ts`, `tests/e2e/startup.spec.ts`).

The storage, login and offline flows also run against the Firebase emulators
(`tests/e2e/emulator/`): `npm run test:e2e` starts the Auth and Firestore emulators
(`demo-kalendar`) and runs Playwright inside them. These specs use a second build,
`npm run build:emulator` (`vite build --mode emulator`, into `dist-emulator/`), served on port 4371;
they sign in with the test flag `emulatorUser: { email }` (honoured only in an emulator build) or
through the Auth emulator's Google popup, and run one at a time because they share one database.

The flag is not reachable from a URL. E2E specs have their own `tsconfig.e2e.json` with DOM
types, because code passed to `page.evaluate` runs in the browser.

Every `npm run test:e2e` builds the current code and serves it itself on its own ports, 4370 and
4371 (`scripts/e2ePort.ts`). The `npm run preview` port 4173 is separate, so a manual preview can stay
open. Playwright never reuses a running server. If port 4370 or 4371 is busy, for example because of a
stale server from an interrupted run, the run stops at once and the message says how to find
and stop that process.

Other e2e notes:

- Service workers are blocked in every spec except `pwa.spec.ts` and the offline start-up tests
  of `tests/e2e/emulator/offline.spec.ts`. `pwa.spec.ts` tests install,
  offline use and the update banner. It simulates a new deploy by changing one character of
  `dist/sw.js` (and restores it), because Playwright cannot intercept the browser's
  service-worker update check.
- `performance.spec.ts` checks the time budgets of SPEC 7.1 with 10 years of data. It runs in
  its own Playwright project after all other tests, so nothing competes for the CPU.
- `a11y.spec.ts` runs axe (WCAG A/AA) on every screen and dialog; `keyboard.spec.ts` uses the
  app without the mouse.

## PWA

`vite-plugin-pwa` with `registerType: 'prompt'` and an own service worker, `src/sw.ts`
(`injectManifest`; the `generateSW` template breaks on a project path with an apostrophe).
It precaches the whole build (fonts, seed and jsPDF chunks included), so after the first visit
everything works offline. `src/pwa/registerSw.ts` reports a waiting version to
`src/state/updateStore.ts`; the banner "Доступна новая версия — Обновить" saves pending
changes, activates the new version and reloads only while no dialog is open. An open app checks
for a new version every hour.

Icons: edit `public/icon.svg`, run `npm run icons`, commit the generated PNGs and `favicon.ico`.

## Project layout

See SPEC §6.2. `src/domain` and `src/layout` are pure TypeScript (enforced by ESLint).
UI strings live only in `src/i18n/ru.ts`.

## CI and deployment

`.github/workflows/ci.yml` runs on every push and pull request:
install → lint → format check → typecheck → unit tests → emulator tests → build →
e2e against the build.
On `main`, after CI passes, `dist/` is deployed to GitHub Pages. `release/2.0` is the 2.0
integration branch: CI runs there but never deploys; milestone PRs target it.
Vite `base` is `/kalendar-vystavok/`.

**`release/2.0` merges into `main` only at the 2.0.0 release** (M12 done, version 2.0.0).
Every push to `main` goes live, and M10 replaces the folder storage. CI enforces this: a pull
request from `release/X.Y` into `main` fails unless `package.json` has a final version `X.Y.Z`;
a pre-release such as `2.0.0-rc.1` (the preview) is refused (`scripts/releaseGuard.ts`).
(PR #25 merged M9 into `main` early, on 2026-12-18. That was harmless, because M9 adds no app
code: the 1.4.0 app and its e2e suite are unchanged.)

One-time repository setup:

1. The repository must be public (free GitHub Pages).
2. Settings → Pages → Build and deployment → Source: **GitHub Actions**.

Dependabot (`.github/dependabot.yml`) checks npm and GitHub Actions weekly.

## Versioning

Semantic version in `package.json`, shown in the app footer. Changes are recorded by hand in
[CHANGELOG.md](CHANGELOG.md).

Release steps:

1. Bump `version` in `package.json` (and `package-lock.json`, via `npm version <x.y.z>
--no-git-tag-version`), add the `CHANGELOG.md` entry.
2. `npm run check`, `npm run build`, `npm run test:e2e`: all green.
3. Merge the pull request to `main`; CI deploys to GitHub Pages.
4. Tag the merge commit, for every release: `git tag -a v<x.y.z> -m "Release <x.y.z>"` and
   `git push origin v<x.y.z>`. The rollback below and the off-site backup (SPEC 4.9) use these
   tags. Releases before 1.4.0 were not tagged.
5. Before a release for the secretary: print one A3 and one A4 page on the office printer and
   open the app on her PC (SPEC 7.2 manual checks). Open apps show the update banner within an
   hour, or on the next start.

### Rollback

Actions → **Rollback** → Run workflow, with an existing release tag such as `v1.4.0`
(`.github/workflows/rollback.yml`). It builds that tag and deploys it to GitHub Pages without
running the tests (the tag was tested at its release); it refuses any input that is not an
existing `vX.Y.Z` tag. The next push to `main` deploys `main` again, so after a rollback revert
the release on `main` before anything else is merged.

The user guide for the secretary is [docs/USER_GUIDE.ru.md](docs/USER_GUIDE.ru.md).
