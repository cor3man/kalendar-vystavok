# Changelog

All notable changes to this project are documented here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [Unreleased]

Version `2.0.0-rc.1`: the build of the preview. It becomes 2.0.0 on release day
(docs/RELEASE_2.0.md).

### Added — M12 Release 2.0 (release/2.0)

- Login notices (SPEC 4.6, 5.13). «Выйти» that cannot clear the local copy of the data says so on
  the login screen until the next sign-in, instead of only logging a console warning. With two
  real tabs this does not happen: Firestore's multi-tab cache lets one tab clear it. The other
  tab, though, used to stay on the main screen signed out, and its next save failed. Now it
  follows to the login screen with «Вы вышли из календаря в другой вкладке»; its unsaved changes
  are lost, as when signing out offline.
- Off-site backups (SPEC 4.9): `scripts/backupFirestore.ts` writes `data`, `countries`, `logos`
  and `users` (never `allowlist`) as JSON plus an importable `kalendar-data_YYYY-MM-DD.json`; the
  collection files are kept even when the data is invalid, and the script then fails.
  `docs/backup-workflow.yml` is the weekly workflow for the private backup repo. Dev dependency
  `firebase-admin`.
- Preview of `release/2.0` (approved M12, SPEC Decision 22, 6.4): `npm run deploy:preview` deploys
  the production build, under the same base path, to a 30-day Firebase Hosting preview channel of
  the real project. By hand, from a clean `release/2.0` only; HTML, `sw.js` and the manifest are
  served `no-cache`.
- `docs/RELEASE_2.0.md`: deploying the rules, the console checklist, the preview, the release-day
  runbook and the rollback (including re-releasing after a revert). `docs/ACCEPTANCE_2.0.ru.md`:
  Vlad's acceptance test on the preview.
- Rollback (on `main`, PR #34): `.github/workflows/rollback.yml` redeploys an existing release tag
  to GitHub Pages; tag `v1.4.0`. From now on every release is tagged. Tested on 2026-12-20 with
  `v1.4.0` (69 s, the live site still shows v1.4.0) and with a missing tag (refused before the
  build); recorded in `docs/RELEASE_2.0.md`.

### Changed — M12

- Release branch guard (`scripts/releaseGuard.ts`, run by CI): `release/X.Y` → `main` needs a
  **final** version `X.Y.Z`; a pre-release such as the preview's `2.0.0-rc.1` is refused. Before,
  any `X.Y.*` passed.
- Off-site backups are set up and run once by hand **before** the release
  (`docs/RELEASE_2.0.md`, section 4). The workflow template takes an optional `ref` for manual
  runs: until `v2.0.0` exists, no tag has the backup script, so the first run uses `release/2.0`.
- `Session.signOut()` returns `{ cacheCleared }`; new `Session.onSignedOut()` (SPEC 6.3).
- `docs/USER_GUIDE.ru.md` for 2.0: sign-in, working together, offline, moving from 1.x; the data
  folder, backups list and one-window sections are gone.
- README: Firebase set-up, allowlist, emulators, preview, off-site backups. The minimum Java
  (25) is stated once there and pinned in `.java-version`, which CI installs.
- SPEC: Decision 22, 4.6, 4.9, 5.13, 6.2–6.4, 7.1, 7.2 and §8 M12, as approved for M12.

### Tests — M12

- Unit: the release guard (final versions, pre-releases, other lines, branch names, wired in CI).
- Unit: sign-out results and the notices in the store, the memory and Firebase sessions and the
  lazy backend; preview staging and the hosting config; deploy scripts never run by tests or CI.
- Emulator: the backup script (collections, no allowlist, importable data file, invalid data,
  empty database).
- E2E: the cache notice on the memory flag (plus the a11y audit); two real tabs on the emulators,
  where «Выйти» in one clears the cache and sends the other to the login screen.
- By hand: the preview config on the Hosting emulator (redirect, cache headers, service worker
  scope); a 2.0 export parsed by the `v1.4.0` import code (accepted, identical).

### Demo — M12

`npm run test:e2e`. By hand: open the app in two tabs against the emulators, «Выйти» in one: the
other shows «Вы вышли из календаря в другой вкладке».

### Added — M11 Login, start-up and offline (release/2.0)

- Google sign-in (SPEC 5.13): the login screen «Вход» with «Войти через Google» (popup, never
  redirect), «Вход…» while signing in, and the errors «Окно входа закрыто», «Браузер заблокировал
  окно входа — разрешите всплывающие окна», «Нет связи с сервером» and «Не удалось войти»
  (details collapsed). An account that is not allowed sees «Нет доступа» with «Вы вошли как …» and
  «Выйти».
- «Выйти» in the Data dialog, with the signed-in e-mail; on the start-up error, «Нет доступа» and
  invalid-data screens too. It saves pending changes first and asks «Несохранённые изменения будут
  потеряны. Выйти?» when they cannot be saved. Signing out clears the local cache.
- Start-up with timeouts (SPEC 4.10, closes #19): load the app, restore the session, seed and
  load, each step with 15 s. «Загрузка…» never stays longer: the error screen «Не удалось
  загрузить данные» gives the reason (no network, no access, timeout, failure), «Повторить»,
  «Выйти» and «Подробнее». An app chunk that fails to load shows it too; «Повторить» then reloads
  the page.
- Invalid data (SPEC 4.4): «Загрузить из файла» replaces it with a JSON file after the counts are
  confirmed; the stored documents are downloaded first as
  `kalendar-data_invalid_YYYY-MM-DD_HH-mm-ss.json`.
- Offline read-only mode (SPEC 4.6): Firestore's persistent local cache keeps the last loaded
  data. Without a connection the banner «Нет связи — изменения не сохраняются» shows, editing,
  undo, the catalogue, holidays, the shared settings and imports are disabled; year, format, the
  layer filter and the personal settings still work and are written later. PDF, print and export
  work. The app is online again when the browser reports a network and a read from the server
  succeeds (checked every 10 s); then pending changes are saved (the conflict dialog may follow),
  or, without any, the data is read again. A start-up without a connection opens the cached data
  read-only, or shows «Нет связи с сервером» with «Повторить» when nothing is cached.

### Changed — M11

- Personal settings in `users/{uid}` are read field by field: valid fields are kept, only missing
  or invalid ones get their default; each list of the layer filter counts on its own. Before, one
  bad field reset them all. The shared data stays strict (SPEC 4.4).
- Storage contract (SPEC 6.3): `LoadResult.fromCache`, `checkConnection()`, a forced save before a
  load (an import over invalid data), and the raw documents on `DataFileError('invalid')`.
- The Firebase chunk is loaded once for the session and the storage (`state/lazyBackend.ts`,
  replaces `lazyStorage.ts`).
- `npm run test:e2e` runs inside `firebase emulators:exec`, so it needs Java 25 too. A second
  build, `npm run build:emulator` (`dist-emulator/`, port 4371), serves the emulator specs.

### Tests — M11

- Unit: the start-up steps, errors and timeouts with fake timers; the offline transitions; the lazy
  backend; the sign-in error mapping and the memory session; the store's login, sign-out, offline
  and invalid-data flows; lenient personal settings field by field.
- Emulator (Vitest): the cached load when the server cannot be reached, nothing cached → offline,
  `checkConnection`, a forced save over invalid data, the raw documents, personal settings field
  by field.
- E2E on the memory flag: login and its errors, «Нет доступа», «Выйти» with and without unsaved
  changes, every start-up step failing or never finishing (15 s with Playwright's clock), a chunk
  that fails to load, invalid data replaced from a file, offline banner and read-only mode,
  start-up offline with and without cached data; a11y audits of the new screens.
- E2E against the emulators (`tests/e2e/emulator/`): the Auth emulator's Google popup, a closed
  popup, an account not on the allowlist, two users keeping their own view settings, «Выйти»
  clearing the cache; seed once with two users racing, autosave and reload, another user's view
  after a reload, conflict reload / overwrite, invalid data from a file, export and 1.x import
  that prints; offline, back online, start-up offline with and without cache (service worker on).

### Demo — M11

`npm run test:e2e` (memory and emulator projects). By hand: `npm run emulators`, then
`npx vite --mode emulator`: the login screen; «Войти через Google» opens the emulator's account
picker; an account without `allowlist/{email}` sees «Нет доступа». DevTools → Network → Offline
shows the banner and disables editing; back online, the changes are saved.

### Fixed — loading older schema versions from Firestore (release/2.0, before M11)

- Data in Firestore saved by an older app version now opens migrated, as SPEC 4.5 requires. Before
  this, reassembling the documents added empty shared settings before the migration, which hid
  the defaults the migration adds. A v1 main document was rejected as invalid, which would have
  locked every user out of live data after a schema change.
- The migrated data is saved back once by autosave, with the revision check (not an undo step).
  If another user saved in between, the usual conflict dialog appears.
- Tests: an emulator test loads v1 and v2 `data/main` documents, migrates them and saves them back
  (a save that meets another save is refused). Store tests check one save-back and the conflict
  case. A mapping test checks that missing shared settings are not added.

### Changed — M10b Store and UI on the v2.0 Storage (release/2.0)

- The store uses only the v2.0 `Storage` (SPEC 6.3). Start-up seeds an empty database once with
  the lazily loaded seed (4.2), then loads the data (4.4). There is no start screen any more.
- Settings split (Decision 33): a change of `weekendTint` or `heldMark` is a revision-checked save
  of the data. Year, format, layers, selection mode, start-up and recent colours go to the user's
  own document, debounced 800 ms, without a revision and never in conflict. While data of a newer
  app is open read-only, nothing is written, personal settings included.
- Import (4.7) first downloads the current data as
  `kalendar-data_before-import_YYYY-MM-DD_HH-mm-ss.json`; if that download fails, nothing is
  replaced. The import is one undo step; the personal part of the file's settings goes to the
  importing user, the shared part to `data/main`.
- Conflict dialog with the 4.3 texts: «Данные изменены другим пользователем», «Загрузить заново»,
  «Перезаписать». The save error banner says «Слишком много данных для сохранения» when the main
  document is over the limit.
- Interim screens until M11: «Данные в базе повреждены» (details, «Повторить») and «Не удалось
  загрузить данные» (offline, no access or failure; details, «Повторить»).
- The real build wires `FirestoreStorage` through `src/firebase/app.ts`, in its own chunk; the
  user is whoever Firebase Auth restores. Sign-in comes in M11, so until then this build stops on
  the start-up error «Нет доступа к данным». release/2.0 is not deployed.
- `memoryStorage` implements the new contract with the Firestore documents and the same mapping
  and schema. It simulates other users' saves and failures. The e2e test flag keeps its data in
  `sessionStorage`, so reloads keep data. It can start from given data or documents, or with
  nobody signed in.

### Removed — M10b

- The data folder: the File System Access adapter, the folder storage, the backup policy and
  backups list, the one-tab Web Lock, the start and «Браузер не поддерживается» screens, «Сменить
  папку», and all their strings (SPEC 4.6, 4.7, 5.1).

### Tests — M10b

- Unit: the store on the new memory storage: seed once, load, invalid data, start-up errors and
  retry, newer data read-only, both autosave channels, failures and `tooLarge`, conflict reload and
  overwrite, import with the download first, and a 1.x file. Also contract tests for
  `memoryStorage` mirroring the emulator adapter tests, the lazy storage, and the file names.
- E2E: the storage flows on the memory flag (seed, reload, conflict, save error, too large,
  invalid data, start-up error, newer data); import with the download first and its undo; the a11y
  audit of the two interim screens. The settings, layers and performance specs reload through
  the memory flag instead of an OPFS folder.

### Demo — M10b

`npm run test:e2e -- storage.spec.ts data.spec.ts`. In a dev build with the test flag, the app
opens straight on the seed. «Данные» → «Импорт» of a 1.x export first downloads
`kalendar-data_before-import_…json`, then replaces the data, and one Ctrl+Z brings it back.

### Added — M10a Firestore storage adapter (release/2.0; not used by the app yet)

- The v2.0 `Storage` contract (SPEC 6.3): `load`, revision-checked `save`, `seedIfEmpty`,
  `savePersonal`, `info`. The 1.x contract is kept as `FolderStorage` until M10b replaces it.
  The `Session` interface and `SignInError` (`src/firebase/session.ts`); the implementation
  comes in M11.
- `src/storage/firestoreMapping.ts` (pure): `DataFile` ↔ `data/main`, `countries/{id}`,
  `logos/{exhibitionId}` and `users/{uid}`, including the shared / personal settings split
  (Decision 33). Orphan documents are ignored and deleted by the next save. Also the image diff
  of a save, the split into transactions of at most 400 writes and 8 MiB, and the 900 KB guard
  on the main document.
- `src/storage/firestoreStorage.ts`: the Firestore adapter. Loads re-check the revision and read
  at most 3 times. Saves are transactions that check and raise the revision and write only
  changed images. An overwrite re-reads the image documents first. The seed is written once, in
  a transaction. Firestore errors map to `StorageError` (`offline`, `denied`, `tooLarge`,
  `failed`).
- `parseDataValue` and `parsePersonalSettings` in the schema. A user without personal settings
  gets the 5.10 defaults, opening on the current year in the «Год» format.
- Unit tests for the mapping, the diff, the chunking and the error mapping. Emulator tests for
  the adapter, run as allowlisted members under the real rules: round trip with flags and
  logos, diff and orphan deletion, split saves, size guard, conflict and overwrite, seed race,
  per-user settings, invalid and missing data, denied, offline load.

### Added — M9 Firebase foundation (on main since 2026-12-18, PR #25; not used by the app yet)

- Runtime dependency `firebase` (Auth and Firestore SDK, SPEC Decision 34); not used by the app
  yet. Dev dependencies `firebase-tools` (emulators, rules deploy) and
  `@firebase/rules-unit-testing`.
- `.env.production` (web config) and `.env.emulator` (`demo-kalendar`); `src/firebase/config.ts`
  reads them and refuses emulator mode with a non-demo project id.
- `firestore.rules` (SPEC 4.8): Google sign-in, verified e-mail and an allowlist entry are
  required; `users/{uid}` for its owner only; the allowlist and every other path are closed.
  Replaces the temporary connectivity rule once deployed.
- `npm run test:firebase` (emulator tests, part of `npm run check` and CI), `npm run emulators`,
  `npm run deploy:rules`. Rules tests for every access case; a guard test that no test reaches
  the real project.

### Removed

- The throwaway connectivity check `public/firebase-check.html` with its service-worker and
  e2e exceptions.

### Changed

- E2E tests build and serve the current code on their own port, 4370, and never reuse a running
  server. A busy port stops the run at once with a clear message. Before this, a stale preview
  server on 4173 could make the tests run against an old `dist/`.
- SPEC v2.0 (docs only): Firebase storage replaces the local data folder — Firestore layout
  (4.2), revision-checked saves (4.3), offline read-only mode (4.6), accounts and security rules
  (4.8), weekly off-site backups (4.9), start-up with timeouts (4.10, issue #19), login screen
  (5.13), emulator tests (7.2) and milestones M9–M12.
- SPEC v2.0 review: Google sign-in only (popup); personal settings per user in `users/{uid}`,
  only the weekend tint and the held mark shared; rules check access only; the scheduled backup
  workflow lives in the private backup repo; milestones are pull requests into `release/2.0`.

## [1.4.0] — 2026-11-28 — M8 Logo import

### Added

- «Импорт логотипов (ZIP)» on the Exhibitions tab (SPEC 5.12): pick one ZIP (max 50 MB) of PNG,
  SVG or JPG files named after the exhibitions' full names, at any folder depth. Nothing changes
  until the report is confirmed: «Будут добавлены», «Заменят текущий логотип» (old and new side by
  side), «Не найдены выставки для файлов», «Файлы подходят к нескольким выставкам», «Несколько
  файлов для одной выставки» (all skipped), «Не удалось прочитать» and «Выставки без логотипа
  после импорта». JPG logos are marked «JPG без прозрачного фона — логотип будет в белой рамке».
  «Применить» sets every logo in one undo step; «Отмена» and «Закрыть» change nothing.
- Russian file names from Windows Explorer are read correctly: names without the UTF-8 flag that
  are not valid UTF-8 are decoded as CP866.
- Limits against oversized archives: «Архив больше 50 МБ»; an entry over 20 MB unpacked (stated
  or actual) is not read; more than 200 MB unpacked in all refuses the archive («Не удалось
  открыть архив»).
- Runtime dependency `fflate` (MIT, ~8 KB), loaded only when an archive is picked.
- Unit tests: entry classification, matching, duplicates and ambiguous names, every report
  category, applying; the ZIP reader (name decoding, stored and deflate, CRC, encrypted, ZIP64,
  20 MB and 200 MB limits) with a CP866 fixture archive; the store action as one undo step; a scan
  that no source file inserts markup. E2E: import, report, apply and undo; replacement and cancel;
  nothing matched; unreadable and too large archives; CP866 names; an SVG with scripts through the
  ZIP and the single upload never runs. The report is in the axe and keyboard checks.

### Changed

- Name comparison (SPEC 4.1): unique names and the exhibition search now also ignore runs of
  whitespace, treat ё as е and compare Unicode-normalised (NFC) text. An item that keeps its
  stored name can still be saved if an older file already holds a name that is now equal.
- SPEC 4.1, 5.12 and Decision 28 updated as approved for M8; logos and flags are only ever drawn
  as images, never inserted as markup.
- `docs/USER_GUIDE.ru.md`: new section 9 «Импорт логотипов» (later sections renumbered).

### Fixed

- Cancelling a file picker (logo, flag, ZIP) no longer closes the dialog around it. Chrome fires
  a bubbling `cancel` at the file input, which the dialog took for Esc, so the exhibition or
  country form closed and the typed values were lost.

### Demo

Name a few logo files after exhibitions of the seed («ТрансРоссия.png», «Transport
logistic.svg»), add a file with an unknown name, and zip the folder with «Отправить → Сжатая
ZIP-папка». «Каталог» → «Выставки» → «Импорт логотипов (ZIP)»: the report lists two additions and
one file without an exhibition. «Применить» shows the logos in the list and the calendar; one
Ctrl+Z removes both.

## [1.3.0] — 2026-11-28 — M7 Directions, groups and layers

### Added

- Directions and groups (SPEC 4.1, 5.5): new catalogue tabs «Направления» (in order, ↑ / ↓ to
  move, rename, delete) and «Группы» (by name, rename, delete), each with the number of
  exhibitions. The exhibition form gets «Направление» (one or «Без направления») and «Группы»
  (checkboxes); the exhibition list shows both. Deleting a direction or group in use asks first,
  says how many exhibitions use it, and clears the references in the same undo step.
- «Слои» (SPEC 5.11): a popover next to the format with checkboxes for directions (plus «Без
  направления»), groups and cities; OR within a section, AND between sections; «Показать все».
  Esc or a click outside closes it. The filter applies to the preview, the PDF, the event list
  and the event warnings; lanes are computed for the matching events only. Holidays, weekends and
  the background year are never filtered; the PDF file name does not change.
- Active filter (SPEC 5.2, 3.2): the «Слои» button gets a magenta outline and a chip shows the
  filter text with "×"; the PDF prints the same text as a grey subtitle under the title
  («Направление: Транспорт · Город: Москва»), shrinking to 2 and then cut with "…".
- The filter is saved in the settings and restored on start; it is not an undo step. Entries
  that no longer exist are dropped silently. In a read-only window it works like the year and
  format: it applies there and is not written.
- Unit tests: migration v2 → v3 with the real v2 fixture, schema rules for directions, groups and
  layers, direction / group edits, layer matching, city list, pruning, subtitle text, fitting and
  placement, filtered layout and warnings, store actions. E2E: catalogue tabs and form, the
  filter on preview / list / warnings / PDF, delete with confirmation and undo, the filter across
  a reload; the panel and new tabs are in the axe and keyboard checks.

### Changed

- Data file schema v3 (SPEC 4.5): `directions`, `groups`, `directionId` / `groupIds` on every
  exhibition and `settings.layers`. v1 and v2 files are migrated on open (a backup of the
  original is written first).
- The data import summary also counts directions and groups.
- SPEC 3.2: on `split` the subtitle ends 2 mm before the small "Y+1" label (approved M7).
- `docs/USER_GUIDE.ru.md`: new section 8 «Направления, группы и слои».

### Demo

Open the app, «Каталог» → «Направления»: add «Транспорт»; on «Выставки» give it to «ТрансРоссия»
and «Transport logistic». Press «Слои», tick «Транспорт» and «Москва»: only «ТрансРоссия» stays
in the calendar and the list, the chip reads «Направление: Транспорт · Город: Москва», and
«Скачать PDF» prints that line under the year. "×" on the chip shows everything again.

## [1.2.0] — 2026-11-28 — M6 Settings and colours

### Added

- «Настройки» in the toolbar (SPEC 5.10): how days are selected, the weekend tint (grey, pink or
  a custom light colour), whether held events show the ✓ mark, and whether the app opens on the
  last year and format or on the current year in the «Год» format. Changes apply at once, are
  saved with the data and are not undo steps; the button is disabled while read-only.
- Day selection with a click on the first day and Shift+click on the last (SPEC 5.3), now the
  default. The first click marks the day and shows «Shift+щелчок — последний день»; Shift+click
  on the marked day gives a one-day event; Esc, a year or format change, or opening a dialog
  clears the mark. Press-and-drag remains as the «Протягивание мышью» setting.
- Colour picker (SPEC 5.4, Appendix C) in the event dialog, the exhibition form and the settings:
  40 light shades (10 hues × 4 tints, all ten v1.1 colours among them), up to 8 recent colours,
  and «Другой цвет…» with hue and lightness sliders limited to CIE L* 63–95, so black text stays
  readable. Arrow keys move through the grid.
- Unit tests: migration v1 → v2 with the real v1 fixture, settings schema, weekend fill per
  setting, the hidden mark reserving no width, grid and slider lightness, recent colours, start
  view, click-shift rules, store actions. E2E: click-shift flows, settings across a reload,
  startup «current», tint and held mark in the downloaded PDF, picker by mouse and keyboard; the
  settings dialog is in the axe and keyboard checks.

### Changed

- Data file schema v2 (SPEC 4.5): `settings` gains `selectionMode`, `weekendTint`, `heldMark`,
  `startup` and `recentColors`. Existing v1 files are migrated on open (a backup of the original
  is written first) and keep the pink weekend tint they were printed with; new data folders get
  grey `#EFEFEF`.
- The weekend tint is no longer a constant (`COLORS.weekendFill` removed); the layout reads it
  from the settings, so the preview and the PDF follow it alike.
- Drag-based e2e tests select the drag mode first; `docs/USER_GUIDE.ru.md` describes the new
  selection, the colours and the settings (new section 7).
- SPEC bumped to v1.2 (M6–M8).

## [1.1.0] — 2026-11-22 — Weekend tint

### Added

- Saturday and Sunday cells get a pale pink (`#FCE8F1`) background tint in every format, in the preview and the PDF
  (SPEC 3.3). It is drawn first, below the background year, holiday fills, event fills and grid
  lines; a labelled holiday fill replaces it and event fills win over it (SPEC 3.4). Day numbers
  stay magenta.
- The tint is the single constant `COLORS.weekendFill`; pink was chosen over light grey
  `#EFEFEF` after printing both (the temporary `?weekendTint=` switch used for the comparison is
  not part of the release).
- Unit tests: the tint covers exactly the weekend cells in all four formats, draw order, labelled
  holidays and events over it.

### Changed

- The background year is now drawn above the weekend tint and below all other fills (SPEC 3.2).
- SPEC bumped to v1.1.

## [1.0.0] — 2026-11-22 — M5 Release 1.0

### Added

- Installable app (SPEC 5.9, decision 23): web app manifest («Календарь выставок», Russian,
  standalone) and icons generated from `public/icon.svg` (`npm run icons`). Chrome and Edge
  offer "Установить".
- Offline: a service worker (`src/sw.ts`) precaches the whole build, fonts and the seed and
  jsPDF chunks included, so after the first visit the app starts, creates a data folder and
  exports PDFs with no network.
- Update banner "Доступна новая версия — Обновить": saves pending changes, then switches to the
  new version. The page never reloads on its own while a dialog is open; it waits until the last
  dialog is closed. An open app checks for a new version every hour.
- `docs/USER_GUIDE.ru.md`: install, first run, add / edit / print, backups, updates, problems.
- E2E: installable manifest, offline reload with folder creation and PDF export, update and "no
  reload under a dialog" (`pwa.spec.ts`); axe WCAG A/AA audit of every screen and dialog
  (`a11y.spec.ts`); keyboard-only create / open / delete / undo and focus return
  (`keyboard.spec.ts`); performance budgets with 10 years of data (`performance.spec.ts`).
- Unit tests: update store, PDF image sizes, layout time with 10 years of data.
- Dev: a Claude Code PreToolUse hook (`.claude/hooks/blockPipedChecks.ts`) refuses Bash and
  PowerShell commands that pipe a check into `tail`, `head` or `Select-Object`.
- Dependencies: `workbox-window` (runtime, used by the service-worker registration);
  `vite-plugin-pwa`, `@vite-pwa/assets-generator`, `workbox-core`, `workbox-precaching`,
  `workbox-routing`, `@axe-core/playwright` (dev).

### Changed

- PDF images are embedded at their largest printed size at 600 dpi (office printer
  resolution): SVG flags were rasterised at 4× their pixel size (about 4 800 dpi); logos are
  only made smaller, never enlarged. A year with 200 events, 30 flags and about 200 logos now
  exports in 1.8–2.6 s instead of 3.6–3.8 s. The rule is now in SPEC 3.7.
- Performance tests enforce the SPEC 7.1 budgets locally and allow twice the budget on CI
  (`process.env.CI`); measured times and budgets are always logged.
- `src/sw.ts` documents why the injectManifest worker is kept: it holds only the standard
  Workbox precaching that generateSW would emit, plus `clientsClaim()` on first install.

### Security

- `npm audit --omit=dev`: 0 vulnerabilities in production dependencies. 4 moderate advisories
  remain in dev-only build tooling (`glob` / `minimatch` via `workbox-build` via
  `vite-plugin-pwa`); the only offered fix is a breaking downgrade of `vite-plugin-pwa`.

### Fixed

- Esc in the exhibition or country form closed the catalogue under it too; it now closes only
  the topmost dialog.

### Performance (SPEC 7.1)

Measured on the development PC with 10 years of data (2 000 events, 300 exhibitions with
logos), year view: app start 0.4–0.6 s (budget 2 s), preview of a year with 200 events
86–121 ms (budget 200 ms), first PDF export 1.8–2.6 s (budget 3 s). Layout alone: under
200 ms in every format (unit test).

### Demo

Open <https://cor3man.github.io/kalendar-vystavok/> in Chrome and press "Установить" in the
address bar: the app opens in its own window. Close it, turn off the network, start it from
the desktop icon: it works, and "Скачать PDF" still downloads the calendar. After the next
deploy the banner "Доступна новая версия" appears; "Обновить" switches to it.

## [0.5.0] — 2026-11-21 — M4 Editing

### Added

- Day selection on the calendar (SPEC 5.3): press on a day, drag, release to add an exhibition
  for those dates, also across months; selected days are highlighted with a tooltip ("31 марта –
  2 апреля 2027"); Esc cancels. A click on an exhibition opens it, a click on an empty day starts
  a one-day exhibition. Works with mouse, pen and touch, and after scrolling or resizing.
- Event dialog (5.4): exhibition combobox with search and "Создать выставку «…»", dates (swapped
  when reversed), city with suggestions, country with flags, 10 colours plus a custom colour with
  a warning for dark colours, "Выставка проведена", note. "Удалить" with a toast "Удалено.
  Отменить" (8 s) and "Копировать на следующий год" (+364 days, not held, editable).
- Catalogue (5.5): exhibitions and countries in tabs; add, edit, delete; logo and flag upload
  (PNG, JPG, SVG; resized to 600 × 300 / 160 × 120, max 200 KB); live preview of the short name in
  a 3-day cell; an exhibition or country in use cannot be deleted and the app lists the events.
- Holidays (5.8): table of the visible years; add, change the label, delete; "Заполнить
  праздниками Беларуси" without duplicating dates.
- Undo / redo of the last 20 changes (5.6): toolbar buttons, Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z.
  Import and backup restore can be undone too.
- Warnings panel (5.7) and the event list of the visible period (5.2) under the calendar; a
  click opens the event (or the holidays for "Нет праздников на год").
- Toolbar: "+ Выставка", undo / redo, "Каталог", "Праздники".
- Unit tests for the edit rules, undo history, date ranges in words, colour lightness, hit-test,
  selection geometry and the short-name preview; e2e tests for every editing flow of SPEC 7.2.

### Changed

- SPEC 5.1, 5.4, 5.6, 7.2, §8 M4 and Appendix C updated with the approved M4 decisions: catalogue
  and holidays are modal dialogs; a copy is not held; the dark-colour warning uses CIE lightness
  L* < 45; the offline e2e test comes with the PWA in M5.
- A read-only window (other tab, newer file) disables all editing.

### Fixed

- Closing a dialog no longer scrolls the page. Focus still returns to the button that opened it,
  but without scrolling; a click on the calendar no longer leaves the focus on an event-list
  button further down, which closing the dialog used to scroll to.

### Demo

Open the app with a data folder. Drag over 10–12 August: the dialog opens with these dates; type
"Trans", pick "Transport logistic", save: it appears in the calendar and the list. Click
"ТрансРоссия", tick "Выставка проведена": a check mark appears. Delete it and press "Отменить" in
the toast. "Каталог" adds a country with a flag and an exhibition with a logo; "Праздники" fills
the Belarus holidays of a new year.

## [0.4.0] — 2026-11-21 — M3 Storage

### Added

- Data folder (SPEC 4.2): start screen with "Создать новую папку данных" / "Открыть
  существующую", one-click "Продолжить работу" for the remembered folder (handle in IndexedDB),
  "Выбрать другую папку". Creating never overwrites a folder that already has data. Browsers
  without File System Access get the "unsupported" screen.
- Autosave (4.3), debounced 800 ms, with a status in the toolbar. Writes are atomic
  (`createWritable`). Backups: one on every app start, at most one per 10 minutes while
  editing, newest 30 kept; names carry milliseconds and a counter suffix (`_2`) if taken, so
  an existing backup is never overwritten. External changes are detected by `lastModified`; autosave stops and
  asks to reload from disk or overwrite. A failed save keeps the data in memory, shows a banner
  with "Скачать резервную копию" and retries on the next change. The app saves when the tab is
  hidden and warns before closing with unsaved changes.
- zod schema of the data file and a migrations framework (4.4, 4.5). An invalid file is never
  overwritten: the app offers the newest valid backup and keeps the broken file as a
  `kalendar-data_invalid_…` copy. A file from a newer app version opens read-only.
- One tab at a time (4.6): a second tab holds no Web Lock and stays read-only.
- Data screen ("Данные"): folder, last save, version, backups with restore, export to JSON,
  import with a summary and confirmation (4.7), change folder.
- `memoryStorage` for unit and e2e tests; e2e tests on the real adapter with an OPFS folder.
- Dependency: `zod` (runtime, SPEC 6.1).

### Changed

- The seed data (with flags) is loaded with a dynamic import, only when a new folder is
  created; it is now a separate 432 KB chunk instead of part of the main bundle.
- The year and format are saved in the data file's `settings`.
- SPEC 4.2–4.7, 5.1, 6.3 and 7.2 updated with the approved M3 decisions, including the
  extended `Storage` interface.

### Demo

Open the app in Chrome, choose "Создать новую папку данных" and pick an empty folder: the
seed calendar appears and `kalendar-data.json` is written there. Change the year, reload, press
"Продолжить работу": the year is kept and `backups/` has a copy. "Данные" exports and imports
JSON and lists the backups. A second tab says "Приложение уже открыто в другом окне".

## [0.3.0] — 2026-11-21 — M2 PDF export

### Added

- `src/render/pdf/renderPdf.ts`: draws a `LayoutResult` into a jsPDF document of exactly the
  page size (3.1): vector rectangles, lines and the check-mark path, real text with embedded
  PT Sans Narrow (selectable, searchable Cyrillic), rotated and clipped text, flags as PNG stored
  once per image and reused.
- Browser-side assets (`pdfAssets.ts`): the bundled TTF files, SVG flags rasterised to PNG.
- Toolbar: "Печать" (opens the PDF in a new tab; downloads it if the browser blocks the tab) and
  primary "Скачать PDF" (`Kalendar_<title>_<format>.pdf`). jsPDF is loaded on first use, in its
  own chunk.
- Unit tests that parse the PDF with pdfjs-dist (page size, every text shape, embedded fonts,
  image reuse, anchors of right-aligned and rotated text, clip operators); e2e tests download
  each format and check file name, page size and event names, and check the print tab.
- Dependencies: `jspdf` (runtime, SPEC 6.1), `pdfjs-dist` (dev, PDF parser for tests).

### Changed

- Text is measured without kerning (canvas, fontkit test measurer, SVG preview) because jsPDF
  does not kern; preview and PDF now match glyph for glyph. SPEC 3.7 updated (approved).
- One shared canvas measurer for the preview and the PDF export.
- Held mark: drawn as a vector check-mark path (new `path` shape) sized to the name's cap height
  and counted in wrapping; PT Sans Narrow has no ✓ glyph.
- SPEC: approved M1 review decisions (clip on text shapes and the `path` shape in 6.3, sizes
  in 3.2–3.3 and 3.6, held-mark rule, per-day lane width backlog item, seed dynamic import in M3).

### Demo

Open the app, pick a format, press "Скачать PDF": the downloaded PDF matches the preview and its
text can be selected and searched. "Печать" opens it in a new tab for the print dialog.

## [0.2.0] — 2026-11-20 — M1 Domain and layout engine

### Added

- `src/domain`: ISO date arithmetic without `Date` objects, Orthodox Easter, Belarus default
  holidays (Appendix B), palette (Appendix C), events → segments → clusters → lanes (SPEC 3.5),
  name-uniqueness and in-use rules.
- `src/layout`: page formats and geometry (3.1–3.4), text wrapping and fitting with the full
  fallback order (3.6), `layoutCalendar` → `LayoutResult` with hit rectangles, grid geometry and
  warnings (5.7). Pure and deterministic; the `TextMeasurer` and export date are injected.
- Seed data (Appendix A) in `src/storage/seed.json`; 30 country flags from `flag-icons` (MIT)
  generated into `src/storage/seedFlags.json` by `scripts/genFlags.ts`.
- PT Sans Narrow Regular/Bold TTF + OFL licence bundled in `src/render/fonts/`.
- Read-only SVG preview of the seed data in all four formats, with year and format selection
  in the toolbar; minimal Zustand store (`zustand` runtime dependency, SPEC 6.1).
- Unit tests for dates, Easter 2020–2035, holidays, segments and lanes, text fitting (every
  fallback step), layout invariants, the reference cells and seed data; 90 % line coverage
  threshold (currently 100 %). E2E tests render each format.

### Demo

Open the app: the 2027 year view shows the nine reference exhibitions in the same cells as
`docs/reference/KALENDAR_2027.pdf`; switch the format and year in the toolbar.

## [0.1.0] — 2026-11-19 — M0 Project skeleton

### Added

- Vite + React 19 + TypeScript (strict) project with the folder structure of SPEC §6.2.
- ESLint (typescript-eslint strict, react-hooks; purity rules for `src/domain` and `src/layout`),
  Prettier, Vitest, Playwright (Chromium).
- GitHub Actions CI (lint, format check, typecheck, unit, build, e2e) and GitHub Pages deployment
  from `main`; Dependabot for npm and Actions.
- `README.md`, `CHANGELOG.md`; `CLAUDE.md` and `docs/SPEC.md` in place.

### Changed

- Reference PDF renamed to `docs/reference/KALENDAR_2027.pdf` to match the spec.

### Demo

Open <https://cor3man.github.io/kalendar-vystavok/>: the page shows "Календарь выставок" and
"Версия v0.1.0" in the footer.
