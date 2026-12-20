# Календарь выставок — Specification v2.0

Dec 18, 2026 · @Aleks

## 1. Overview

The app replaces hand-editing a PDF: the company's exhibition calendar is kept in a browser app and printed as an A3 or A4 PDF. It is a static web app hosted for free and installable in Chrome. Since v2.0 the data lives in one Firebase project (Cloud Firestore) shared by a few signed-in users; without a connection the last loaded data stays readable.

**Problem today.** Every time the manager asks, the calendar PDF is edited by hand: coloured blocks, names, cities and flags placed manually. It is slow and error-prone.

**Users.** Up to three named accounts: the secretary (main editor), Vlad (the manager) and Aleks (developer; maintains the app and the Firebase project). Russian-speaking, non-technical except Aleks, on Windows PCs with Chrome.

**In scope (v1.0)**

- Generate a calendar for a chosen year in four page formats, with weekends and holidays.
- Add, edit, delete exhibitions by selecting days directly on the calendar.
- Mark an exhibition as held.
- Keep a catalogue of exhibitions (name, logo, usual city and country, colour) and a list of countries with flags.
- Edit holidays.
- Export a print-ready vector PDF.
- Safe local storage: autosave, backups, undo.

**Added in v1.2** (milestones M6–M8, section 8)

- Settings: how days are selected, weekend tint, the held mark, what opens on start (5.10).
- A colour picker with a grid of light shades, recent colours and a light-only custom colour (5.4, Appendix C).
- Directions and groups of exhibitions, and a layer filter for the preview, the PDF and the lists (5.11).
- Importing many logos at once from a ZIP file (5.12).

**Added in v2.0** (milestones M9–M12, section 8)

- Shared data in Cloud Firestore instead of the local data folder; every save checks a revision so users never overwrite each other silently (4.2, 4.3).
- Google sign-in for allowlisted accounts only (4.8, 5.13).
- Personal view settings per user (year, format, layer filter, selection mode, recent colours, start-up); only the print look is shared (4.2).
- Offline: the last loaded data is shown read-only (4.6).
- A start-up that never hangs: every step has a timeout and a way out (4.10).
- Weekly off-site backups by a GitHub Action (4.9).
- Removed: the data folder, the start screen, the folder backups and their restore list, the one-tab lock. Data moves from 1.x by JSON export and import (4.7).

**Out of scope** — see Appendix E for the backlog.

- Any sign-in other than Google; managing the allowlist in the app (Aleks edits it in the Firebase console).
- Live collaboration: changes saved by another user appear after a reload, not live (4.3).
- Editing while offline (4.6).
- Firebase Cloud Storage (it needs the paid plan) or any server code of our own.
- Google Sheets storage.
- CMYK or print-shop output (bleeds, crop marks).
- "Dates not confirmed" marks.
- Languages other than Russian in the UI.

**Glossary**

| Term | Meaning |
| --- | --- |
| Exhibition | A catalogue entry: a recurring trade show, e.g. "ТрансРоссия". Holds name, short name, logo, defaults |
| Event | One occurrence of an exhibition: dates, city, country, colour, held flag |
| Segment | The part of an event inside one month column. An event crossing a month boundary has two segments |
| Primary segment | The longest segment of an event (earlier one on a tie). Only it shows city, flag and logo |
| Lane | A vertical strip of a month column. Overlapping events share a column in equal lanes |
| Account | A Google account signed in through Firebase Auth |
| Allowlist | The e-mail addresses that may read and write the data (4.8) |
| Main document | The Firestore document `data/main`: all data except images (4.2) |
| Revision | A counter in the main document, raised by every save; detects concurrent saves (4.3) |
| Personal settings | The view settings of one account, in `users/{uid}`, never revision-checked (4.2) |
| Reference PDF | `docs/reference/KALENDAR_2027.pdf`, the hand-made calendar this app replaces |

## 2. Decisions

All design questions are settled; the agent must not reopen them without asking.

| # | Topic | Decision |
| --- | --- | --- |
| 1 | Browser | Chrome on Windows (Edge also works). Since v2.0 no File System Access is needed, so there is no "not supported" screen; other browsers are not tested |
| 2 | Printing | Office printer, A3 and A4. Page margin 8 mm on all sides |
| 3 | Data location | v2.0: one Firebase project (Spark plan, free), Cloud Firestore in `europe-central2`. Firestore and Firebase Auth only; no Cloud Storage (paid plan). Layout in 4.2. (1.x: a local data folder) |
| 4 | Formats | Four: year (A3 landscape), H1 and H2 (A4 portrait), H2 + next year's H1 (A3 landscape) |
| 5 | Holidays | Belarus by default; editable in the app; working Saturdays not marked |
| 6 | Held events | Shown with a "✓" before the name in the calendar and the PDF (can be turned off in the settings, 5.10); greyed in the list |
| 7 | Three overlaps | Column split in three equal lanes, plus a warning in the app |
| 8 | Space shortage | Fallback order defined in 3.6; the name and flag are never dropped |
| 9 | Font | PT Sans Narrow (Regular, Bold), SIL OFL, Cyrillic. TTF files bundled |
| 10 | Header | Year (or "2027–2028") at top left; "Обновлено: DD.MM.YYYY" small at top right |
| 11 | "2026" marks in the reference | Not implemented (backlog) |
| 12 | Colours | Grid of 40 light shades (10 hues × 4 tints, Appendix C), a row of recent colours and a custom colour limited to light shades. Colours have no fixed meaning; stored as hex |
| 13 | Data model | Exhibition catalogue + events, see 4.1 |
| 14 | Copy to next year | Yes, for a single event |
| 15 | Starting data | Pre-filled with the 2027 events of the reference PDF (Appendix A) |
| 16 | Undo | Undo / redo of the last 20 changes, plus the weekly off-site backup (4.9) |
| 17 | Export | PDF; JSON backup export and import. No Excel |
| 18 | Language | TypeScript (strict) |
| 19 | UI framework | React |
| 20 | Tests | Unit (Vitest) + end-to-end (Playwright). PDF snapshot tests postponed (backlog) |
| 21 | Languages | Code, comments, docs: English. UI: Russian |
| 22 | Hosting | GitHub Pages from a public GitHub repo, deployed by GitHub Actions on every push to `main`. No custom domain. Firebase Hosting is used only for a by-hand preview channel of `release/2.0` before the 2.0 release (6.4, approved M12); the app itself is never served from it. Every release is tagged `vX.Y.Z`; a manual workflow redeploys a tag to Pages (rollback, 6.4) |
| 23 | Install / offline | Installable PWA; "new version available" prompt. v2.0: offline, the last loaded data is shown read-only; PDF, print and export work; editing is disabled until the connection is back (4.6) |
| 24 | Versioning | Semantic version shown in the app; `CHANGELOG.md` kept by hand |
| 25 | Settings | A «Настройки» dialog; settings are stored with the data (`DataFile.settings`, in the main document), not in the browser |
| 26 | Selecting days | Default: click the first day, Shift+click the last. Press-and-drag remains as a setting (5.3) |
| 27 | Directions and groups | One direction per exhibition, any number of user-managed groups; a layer filter by direction, group and city applies to the preview, the PDF and the lists (5.11) |
| 28 | Logo import | Logos imported in bulk from a ZIP file, matched by file name to the exhibition name, applied only after a report is confirmed (5.12). Entry names without the UTF-8 flag are read as CP866 when they are not valid UTF-8 (Windows Explorer on a Russian PC). ZIP reading uses `fflate` (MIT, ~8 KB) for inflating; the app parses the archive directory itself (approved M8) |
| 29 | Schema versions | Each milestone that changes `DataFile` bumps `schemaVersion` with a migration and a fixture test: M6 → v2, M7 → v3 (4.5) |
| 30 | Accounts (v2.0) | Google sign-in only, through Firebase Auth with `signInWithPopup` (never redirect: it breaks on GitHub Pages when the browser blocks third-party storage). Email/Password is disabled. Access only for verified Google accounts whose lower-case e-mail is on the allowlist, which Aleks edits in the Firebase console (the secretary, Vlad, Aleks); everything else is denied by the security rules (4.8) |
| 31 | Firestore layout (v2.0) | `data/main` (everything except images and personal settings, with a revision), `countries/{id}` (with the flag as a data URL), `logos/{exhibitionId}`, `users/{uid}` (personal settings) (4.2) |
| 32 | Concurrent saves (v2.0) | Every save is a transaction that checks the revision; if another user saved in between, the conflict dialog offers reload or overwrite (4.3). No live listener: other users' changes appear after a reload |
| 33 | Settings split (v2.0) | Shared, in `data/main` with the revision check: `weekendTint`, `heldMark` (they change the printout). Personal, in `users/{uid}` without a revision check: `lastYear`, `lastFormat`, `layers`, `selectionMode`, `recentColors`, `startup`. View state never causes conflicts. `DataFile.settings` keeps all fields (4.1), so export and import are unchanged |
| 34 | Firebase SDK (v2.0) | The `firebase` npm package (modular API), bundled by Vite; no CDN at runtime. The web app config is in the build-time env file `.env.production`; it is not a secret, access is guarded by Auth and the rules |
| 35 | Tests (v2.0) | Firebase Emulator Suite (Auth + Firestore) for unit, e2e and CI, always with a `demo-` project id; tests never touch the real project (7.2) |
| 36 | Off-site backups (v2.0) | A weekly scheduled workflow in the private backup repo (not in this public repo: GitHub disables schedules in public repos after 60 days without activity) runs this repo's backup script and commits all collections as JSON; the service-account key exists only as a GitHub secret there (4.9) |
| 37 | Moving to 2.0 | Real data moves by JSON export from 1.x and import in 2.0. An empty database is seeded once on the first sign-in; after that Firestore is the only source (4.2, 4.7) |
| 38 | Start-up (v2.0) | Start-up never hangs: every step has error handling and a timeout, with a clear Russian message and a way out (4.10, fixes issue #19) |

## 3. Calendar layout

One layout engine computes the page as a list of shapes in millimetres; the on-screen preview (SVG) and the PDF both draw from that list, so they always match. All sizes below are in mm; font sizes are cap-independent em sizes in mm.

### 3.1 Page formats

| Format id | Months | Paper | Size (w × h) | Title |
| --- | --- | --- | --- | --- |
| `year` | Jan–Dec of Y | A3 landscape | 420 × 297 | `Y` |
| `h1` | Jan–Jun of Y | A4 portrait | 210 × 297 | `Y` |
| `h2` | Jul–Dec of Y | A4 portrait | 210 × 297 | `Y` |
| `split` | Jul–Dec of Y, Jan–Jun of Y+1 | A3 landscape | 420 × 297 | `Y–Y+1`; small "Y+1" above the Jan column |

### 3.2 Page structure

- Margin M = 8 on all sides.
- Title: top left, bold, magenta `#E6007E`; 14 on A3, 11 on A4. Its cap tops sit on the top margin (baseline = M + 0.7 × title size). "Обновлено: DD.MM.YYYY" at top right, 3, grey `#777`, on the title's baseline, date = day of export.
- Title block: the month header band starts 1.25 × title size below the top margin (A3: y = 25.5; A4: y = 21.75), matching the reference.
- Filter subtitle (M7, only while a layer filter is active, 5.11): one line under the title, left-aligned on the title's x, regular, grey `#777`; 3 on A3, 2.6 on A4; baseline 1.4 × its size below the title's baseline (above the month header band on both papers). It shrinks in 0.1 steps down to 2 to fit the grid width, then is cut with "…". Text: one part per active section in the order Направления, Группы, Города; a part is the label, ": " and the values joined by ", "; parts are joined by " · ". The label is singular for one value (Направление, Группа, Город) and plural for several (Направления, Группы, Города), e.g. «Направление: Транспорт · Город: Минск». «Без направления» is shown as a value under its section. On `split` the available width ends 2 mm before the left edge of the small "Y+1" label (below), so the two never touch (approved M7).
- `split` only: the small "Y+1" label is bold, magenta, 4, centred over the January column, baseline 1.2 above the month header band.
- Month header band: height 8, fill `#2B2B2B`, month names in white bold capitals, centred; 4.6 on A3, 3.6 on A4.
- Grid: one column per month (equal widths), 31 rows (equal heights) filling the rest of the page. Days that do not exist (e.g. 30 Feb) are empty cells.
- Grid lines: 0.2 wide, colour `#2A1F8F`, drawn **above** all fills so every day border stays visible inside events.
- Background year: the 4-digit year (for `split`: Y), bold, colour `#E2E2E2`, anchored to the grid's bottom right, sized so its width is one third of the grid width (about 4 months on A3). Drawn above the weekend tint (3.3) and below all other fills.

### 3.3 Day cell

- Day number at left (regular, 2.7) followed by the weekday abbreviation (Пн Вт Ср Чт Пт Сб Вс, regular, 1.5) with a 0.4 gap, both on one baseline, vertically centred, 1.3 from the left edge.
- Saturdays, Sundays and holidays: number and weekday in magenta `#E6007E`; other days `#151515`.
- Saturday and Sunday cells are filled with the weekend tint chosen in the settings (5.10): grey `#EFEFEF` (default), pale pink `#FCE8F1`, or a custom light colour (`#RRGGBB`). There is no URL switch for it. The tint is drawn first, below the background year, holiday fills, event fills and grid lines. A labelled holiday fill replaces it (3.4); an event fill wins over it (3.5).
- The **number zone** is the left 7.4 of each cell; event text never enters it.

### 3.4 Holidays

- A holiday colours its number magenta (3.3).
- A holiday with a label also fills the whole cell with `#F9C3CB` (replacing the weekend tint, 3.3) and shows the label right-aligned, bold, `#E3311A`, max 3.3, shrinking to fit (min 1.6).
- If an event covers a holiday cell, the event fill wins; the number stays magenta; the label is hidden. Event fills likewise win over the weekend tint.

### 3.5 Events, segments and lanes

1. Split each event into segments, one per month column it touches (an event from 31 Mar to 2 Apr has two). Events reaching outside the page's months are cut to the visible part.
2. Within a column, sort segments by start day, then longer first. Group segments that overlap (directly or through a chain) into a cluster.
3. Assign lanes greedily: each segment takes the lowest lane free on its days. The cluster's lane count n = lanes used.
4. Each lane is colW / n wide; lane i starts at column x + i × colW / n. **Equal split**, the number zone belongs to lane 0.
5. Fill each segment's rectangle (lane width × its days) with the event colour.
6. n ≥ 3 is allowed; the app lists a warning for it (5.7).

### 3.6 Event content and fitting

Text area of a segment: from the lane's left edge (lane 0: from the end of the number zone) + 0.8 to the lane's right edge − 1.0, full height of the segment. Only the **primary segment** shows city, flag and logo; other segments show the name only.

**Horizontal layout (preferred)**

- Name: bold, right-aligned, top-aligned 0.6 below the segment top, word-wrapped, max 4 lines, line height 1.15 × size. Size: largest of 3.4 → 2.1 in 0.1 steps that fits. Manual line breaks from the short name (4.1) are respected.
- A held event shows a check mark before its name while the setting «Отмечать проведённые выставки знаком ✓» is on (`heldMark: 'show'`, default, 5.10); with `heldMark: 'none'` no mark is drawn and no width is reserved for it, in the preview and the PDF alike (held events are still printed). The font has no ✓ glyph, so the mark is a vector path (open polyline, round caps and joins, stroke 0.12 × name size, colour `#151515`): as tall as the name's cap height (0.7 × size), 0.9 × that wide, sitting on the first line's baseline, followed by one space of the name font. Its width is reserved on the first line when wrapping, so it always shares the line with the first word. In the vertical layouts it is rotated with the text; in fallback step 4 it is clipped with the name. The same path is drawn in the SVG and the PDF.
- Logo (optional): centred below the name in the space left above the bottom row; height up to 2.2 × row height, aspect kept, only if at least 2.5 high is available.
- Bottom row (segments of 2+ days): flag at the right edge (height min(3.4, 0.42 × row), width by the flag's aspect, max 2 × height, 0.08 grey border); city right-aligned immediately left of the flag with a 1.0 gap, bold, 3.0 shrinking to 1.6.
- One-day segment: name and flag share the row; city is omitted.
- Paddings: 0.4 free space is kept at the bottom of a segment (below the name, or below the flag in the vertical layouts) and above and below the logo.

**Fallback order** when the horizontal layout does not fit at the minimum name size:

1. Horizontal without the logo.
2. Vertical: text rotated 90° counter-clockwise (reads bottom to top), lines stacked left to right, name lines then the city line, each line aligned to the segment's top; size 3.4 → 1.5; the flag stays horizontal at the bottom right.
3. Vertical without the city.
4. Vertical name at 1.5, clipped to the segment, and a "text does not fit" warning (5.7).

### 3.7 PDF output

- Library: jsPDF. Vector output: rectangles, lines and text as vector; text as real text with embedded PT Sans Narrow (selectable, searchable).
- Images (flags, logos) embedded as PNG, each image stored once and reused.
- Image resolution: each image is embedded at the pixel size of its largest printed size on the page at 600 dpi (office printer resolution). SVG images (flags) are rasterised at exactly that size; raster images (logos) are only scaled down to it, never enlarged, keeping their aspect ratio. More pixels cannot be printed and only slow down the export (7.1).
- Page size exactly as 3.1; no scaling; file name `Kalendar_<title>_<format>.pdf`, e.g. `Kalendar_2027_year.pdf`; the en dash of a `split` title becomes `-` in the file name only (`Kalendar_2027-2028_split.pdf`).
- jsPDF does not apply kerning, so text is measured without kerning everywhere (layout measurer, SVG preview, PDF); the preview and the PDF then place every glyph alike.
- Two actions: "Скачать PDF" (download) and "Печать" (opens the PDF in a new tab for the browser's print dialog).
- The PDF must be pixel-identical in structure to the on-screen preview (same shapes from the same layout result).

## 4. Data model and storage

Since v2.0 all data lives in the app's Firestore database, shared by the signed-in users. It keeps the shape of one `DataFile` (4.1), validated with the same schema and exported and imported as JSON; in Firestore it is split into a main document, image documents and one personal-settings document per user (4.2). Every save is a transaction that checks a revision, so users never overwrite each other silently, and the data carries a schema version for future upgrades.

### 4.1 Entities

```ts
type ISODate = string;          // 'YYYY-MM-DD', calendar date, no time zone
type Id = string;               // random, e.g. nanoid(10)
type ImageData = {              // embedded image
  dataUrl: string;              // 'data:image/png;base64,...' (PNG or SVG)
  width: number; height: number // pixels, for the aspect ratio
};

type Country = { id: Id; name: string; flag: ImageData | null };

type Direction = { id: Id; name: string; order: number };   // v3 (M7); order: position in lists
type Group = { id: Id; name: string };                       // v3 (M7)

type Exhibition = {
  id: Id;
  name: string;                 // full name, e.g. 'Transport logistic'
  shortName: string;            // text printed in the calendar; '\n' = forced line break, max 4 lines
  logo: ImageData | null;
  defaultCity: string;
  defaultCountryId: Id | null;
  defaultColor: string;         // '#RRGGBB'
  directionId: Id | null;       // v3 (M7): one direction or none
  groupIds: Id[];               // v3 (M7): any number of groups, no duplicates
};

type Event = {
  id: Id;
  exhibitionId: Id;
  start: ISODate; end: ISODate; // inclusive, end >= start
  city: string;                 // prefilled from the exhibition, editable
  countryId: Id | null;
  color: string;                // '#RRGGBB'
  held: boolean;
  note: string;                 // internal, never printed
};

type Holiday = { date: ISODate; label: string };   // label '' = number turns red only

type Settings = {               // v2.0: weekendTint, heldMark shared (data/main); the rest personal (users/{uid}), 4.2
  lastYear: number;
  lastFormat: 'year' | 'h1' | 'h2' | 'split';
  // v2 (M6), see 5.10
  selectionMode: 'click-shift' | 'drag';      // default 'click-shift'
  weekendTint: 'grey' | 'pink' | string;      // string = custom '#RRGGBB'; default 'grey'
  heldMark: 'show' | 'none';                  // default 'show'
  startup: 'last' | 'current';                // default 'last'
  recentColors: string[];                     // '#RRGGBB', newest first, max 8, no duplicates
  // v3 (M7), see 5.11; empty lists = section not filtered
  layers: { directionIds: (Id | null)[]; groupIds: Id[]; cities: string[] };  // null = «Без направления»
};

type DataFile = {
  app: 'kalendar-vystavok';
  schemaVersion: 3;             // 1 up to v1.1, 2 from M6 (1.2.0), 3 from M7 (1.3.0)
  savedAt: string;              // ISO timestamp
  appVersion: string;           // semver of the app that saved it
  countries: Country[];
  exhibitions: Exhibition[];
  events: Event[];
  holidays: Holiday[];
  directions: Direction[];      // v3 (M7)
  groups: Group[];              // v3 (M7)
  settings: Settings;
};
```

Rules: an exhibition or country in use by an event cannot be deleted (the app explains which events use it). A direction or group in use can be deleted after a confirmation that says how many exhibitions use it; the references are cleared (direction → none, group removed from `groupIds`) in the same undo step. Names are unique within each entity (exhibitions, countries, directions, groups), compared folded: Unicode NFC, trimmed, runs of whitespace as one space, lower case (`toLocaleLowerCase('ru')`) and ё = е. Names are stored as typed. An item that keeps its stored name can always be saved, even if an older file already holds a name equal to it under this folding (approved M8). Images are resized on import: logos to max 600 × 300 px, flags to max 160 × 120 px; max 200 KB each. Logos and flags (SVG included) are only ever drawn through `<img>`, SVG `<image>` or a canvas, never inserted as markup, so scripts inside an SVG never run (approved M8).

### 4.2 Firestore layout (v2.0)

```
data/main                 main document: all data except images and personal settings, with the revision
countries/{countryId}     one country with its flag
logos/{exhibitionId}      one exhibition's logo; no document = no logo
users/{uid}               personal settings of one account
allowlist/{email}         who may use the data (4.8); edited only in the Firebase console
```

| Document | Fields |
| --- | --- |
| `data/main` | `app`, `schemaVersion`, `savedAt`, `appVersion`, `exhibitions` (every `logo` is `null`), `events`, `holidays`, `directions`, `groups` as in `DataFile` (4.1); `settings: { weekendTint, heldMark }` (the shared settings); `revision: number` (integer ≥ 1, raised by every save, 4.3); `countryOrder: Id[]` (the order of `DataFile.countries`) |
| `countries/{id}` | `name: string`, `flag: ImageData \| null` (the flag as a data URL, 4.1) |
| `logos/{exhibitionId}` | `logo: ImageData` |
| `users/{uid}` | `settings: { lastYear, lastFormat, layers, selectionMode, recentColors, startup }` (the personal settings, 4.1) |

- The app reassembles one `DataFile` from these documents: the countries in `countryOrder`, each logo put into its exhibition, `settings` joined from the shared part and the signed-in user's personal part (defaults of 5.10 when the user has no document yet). Country documents not listed in `countryOrder` and logos of exhibitions that do not exist are ignored and deleted by the next save. An id in `countryOrder` without a document makes the data invalid (4.4).
- Firestore limits a document to 1 MiB. Images are at most 200 KB each (4.1), so every image document fits. The main document is about 0.5 MB for 10 years of data (7.1); a save that would make it larger than 900 KB is refused with a save error «Слишком много данных для сохранения» (4.3).
- Empty database on the first sign-in: when `data/main` does not exist, the app writes the seed (Appendix A: the 30 countries with flags, the seed exhibitions and events, holidays for the current year and the next two, the default shared settings) in one transaction that creates `data/main` with revision 1 only if it is still missing. If two users sign in at once, exactly one seed is written. After that Firestore is the only source: the seed is never written again. The seed is loaded with a dynamic import, only when it is written, to keep it out of the main bundle.

### 4.3 Saving

- Autosave after every change, debounced 800 ms; a status indicator shows "Сохранено" / "Сохранение…" / "Ошибка сохранения".
- Every save is one Firestore transaction: read `data/main`; if its `revision` differs from the revision this window last loaded or saved, stop (conflict, below); otherwise write `data/main` with `revision + 1` and only the country and logo documents that were added, changed or removed since the last save. A transaction applies all its writes or none.
- Large saves (an import with many logos) are split into several transactions of at most 400 document writes and 8 MiB each (Firestore allows 500 and 10 MiB). Each part checks and raises the revision; `data/main` is written in the last part. If a part fails, the save stays pending and is retried; image documents written by earlier parts are not used until the main document lists them (4.2).
- Every save stamps `savedAt` and `appVersion`. Changing a setting (5.10), the year or format, the layer filter (5.11) or the recent colours updates `settings` and is saved too (it is not an undo step; undo and redo keep the current settings).
- Personal settings (Decision 33) are written to `users/{uid}` with a plain write, debounced 800 ms, with no revision and never a conflict; only a change of `weekendTint` or `heldMark` is a save of `data/main`. Offline, personal settings work in the window and are written when the connection is back.
- The status is "Сохранение…" while changes are waiting to be written. The app saves when the tab is hidden and warns before the tab closes with unsaved changes.
- Conflict: if the revision changed (another user or window saved in between), autosave stops and the conflict dialog asks: «Загрузить заново» (load the current data; this window's unsaved changes are lost) or «Перезаписать» (write this window's data over the other change, raising the revision again). Dialog text: «Данные изменены другим пользователем», «Пока вы работали, кто-то другой сохранил изменения. Автосохранение остановлено.»
- On save failure (network, permission, size): keep the data in memory, show a persistent error banner, retry on the next change and when the connection is back (4.6), offer "Скачать резервную копию" (JSON download).
- Saves use transactions only, which fail without a connection; Firestore never queues writes offline.

### 4.4 Loading and validation

- Loading reads `data/main`, then all `countries` and `logos` documents, then the revision of `data/main` again; if it moved in between, it reads again, at most 3 times (then a start-up error, 4.10).
- The reassembled `DataFile` is validated with the schema (zod) as in 1.x: shapes, ISO dates, end ≥ start, `#RRGGBB` colours, PNG / SVG data URLs, unique ids, and references from events and exhibitions to existing exhibitions and countries. Unknown fields are dropped. The fields `revision` and `countryOrder` belong to the storage, not to `DataFile`. Personal settings are read leniently, field by field: `lastYear`, `lastFormat`, `selectionMode`, `startup` and `recentColors` are each kept when valid and replaced by their default of 5.10 when missing or invalid; `layers.directionIds`, `layers.groupIds` and `layers.cities` are each treated the same way on their own. Unknown fields are dropped. Personal settings never make the data invalid; the shared data stays strict.
- Invalid data is never overwritten by autosave. The screen «Данные в базе повреждены» shows the technical details (collapsed) and offers «Повторить», «Выйти» and «Загрузить из файла»: importing a JSON file (4.7) replaces the data after confirmation; before that, the raw documents are downloaded as `kalendar-data_invalid_YYYY-MM-DD_HH-mm-ss.json`.
- Unknown higher `schemaVersion`: open read-only with the message «Данные сохранены более новой версией приложения» if the data still matches the current schema; otherwise treat it as invalid.

### 4.5 Migrations

- `migrations/` holds one pure function per version step (`v1 → v2`, …). On load and on import, steps run in order; the result is validated, then saved (4.3). The original stays in the weekly backup (4.9).
- Every schema change requires a migration and a unit test with a real old-version fixture.
- Steps so far:

| Step | Milestone | Change |
| --- | --- | --- |
| v1 → v2 | M6 (1.2.0) | Adds the settings of 5.10: `selectionMode: 'click-shift'`, `weekendTint: 'pink'` (keeps the tint the v1.1 file was printed with; new data gets `'grey'`), `heldMark: 'show'`, `startup: 'last'`, `recentColors: []` |
| v2 → v3 | M7 (1.3.0) | Adds `directions: []`, `groups: []`, `directionId: null` and `groupIds: []` on every exhibition, `settings.layers` with empty lists |

### 4.6 Offline (v2.0)

The one-tab Web Lock of 1.x is removed: several windows and users may have the data open; the revision check (4.3) protects against silent overwrites.

- Firestore's persistent local cache (IndexedDB) keeps the last loaded data in the browser; Firebase Auth keeps the session.
- The app is offline when the browser reports no network (`navigator.onLine` is false) or a load or save fails because Firestore cannot be reached (`unavailable`). It is online again when the browser reports a network and a read of `data/main` from the server succeeds.
- While offline: a banner «Нет связи — изменения не сохраняются»; every data change is disabled as in read-only mode (editing, undo / redo, catalogue, holidays, settings, logo and data import). Year, format, the layer filter and the other personal settings still work and are written when the connection is back (4.3). PDF, print and export work.
- Changes made before the connection was lost stay in memory and are saved when it is back (with the revision check, so they may lead to the conflict dialog). Back online without unsaved changes, the data is read again from the server.
- Start-up offline: with a remembered session and cached data the app opens read-only with the banner; with no cached data the start-up error «Нет связи с сервером» offers «Повторить» (4.10).
- Signing out (5.13) clears the local cache, so the next person on that PC cannot read the data offline. Other tabs of the app do not block this: Firestore's multi-tab cache closes their copies. If clearing fails anyway, the login screen says so until the next sign-in: «Вы вышли, но копию данных в этом браузере удалить не удалось. Закройте все вкладки и окна приложения, затем войдите и снова нажмите «Выйти».» (approved M12).

### 4.7 Export and import

- "Экспорт" downloads the current data as JSON (`kalendar-data_YYYY-MM-DD.json`), images included, in the `DataFile` format of 4.1. It works offline too.
- "Импорт" loads a JSON file of any schema version (1.x files included), validates and migrates it, shows a summary (counts per entity), and replaces the data after confirmation. Before replacing, the app downloads the current data as `kalendar-data_before-import_YYYY-MM-DD_HH-mm-ss.json`. The import is one undo step (5.6) and is saved like any change. The personal part of the file's settings goes to the importing user's `users/{uid}`; the shared part to `data/main`.
- There is no backup list or restore in the app any more. Restoring means importing a downloaded file or one from the backup repo (4.9).
- Moving from 1.x: export in 1.x, sign in to 2.0, import the file.

### 4.8 Accounts and security rules (v2.0)

- Google sign-in only: Firebase Auth with `signInWithPopup(GoogleAuthProvider)`; redirect sign-in is not used (it breaks on GitHub Pages when the browser blocks third-party storage). Email/Password is disabled in the project. The session is kept in the browser until «Выйти» (5.13).
- Allowlist: one empty document `allowlist/{email}` per allowed account (the e-mail in lower case as the id), created by Aleks in the Firebase console. The addresses are not in the public repo.
- Rules (`firestore.rules` in the repo) check access only; data consistency (revision, split saves, 4.3) is the app's job.
  - A **member** is a signed-in user with `token.firebase.sign_in_provider == 'google.com'`, `token.email_verified == true` and a document `allowlist/{token.email.lower()}`.
  - `data/main`, `countries/{id}`, `logos/{id}`: read and write for members.
  - `users/{uid}`: read and write only for the member whose `uid` it is.
  - `allowlist/*` and every other path: no client access, ever. The temporary connectivity-check rule is removed.
- The rules are unit-tested on the emulator (7.2) and deployed by Aleks with `npm run deploy:rules`.
- The web config (Decision 34) lives in `.env.production`. The GitHub Pages host is an authorized domain of Firebase Auth.

### 4.9 Off-site backups (v2.0)

- The scheduled workflow lives in Aleks's private backup repo, not in this public repo: GitHub disables schedules in public repos after 60 days without activity. It runs weekly (Monday 03:00 UTC) and by hand.
- It checks out this repo at the newest `v*` tag, installs it and runs `scripts/backupFirestore.ts` (Firebase Admin SDK). The script reads `data`, `countries`, `logos` and `users` (never `allowlist`) and writes one JSON file per collection plus the reassembled `kalendar-data_YYYY-MM-DD.json`, importable in the app (4.7); its personal settings are the defaults of 5.10. The collection files are written first, so data the app rejects is still kept; the script then fails. The workflow commits them to the backup repo with its own `GITHUB_TOKEN`; git history keeps every week.
- The only secret is `FIREBASE_SERVICE_ACCOUNT` in the backup repo (key of a service account with read-only Firestore access, role Cloud Datastore Viewer). It never appears in this repo or the logs.
- This repo holds the script (tested on the emulator, 7.2) and the workflow as a template, `docs/backup-workflow.yml`, with set-up steps in the README.
- A failed run fails the workflow, so GitHub notifies Aleks.

### 4.10 Start-up (v2.0)

Steps: load the app → restore the session (no session: login screen, 5.13) → load the data (4.4), or seed an empty database (4.2) → main screen.

- Every step has error handling and a timeout of 15 s. «Загрузка…» never stays longer than that; on any error or timeout the start-up error screen shows «Не удалось загрузить данные», a short Russian reason (no network, no access, timeout, invalid data), «Повторить», «Выйти» (sign out, back to the login screen) and «Подробнее» (technical details, collapsed).
- Signed in but not allowed (Firestore says `permission-denied`): the «Нет доступа» screen with the signed-in e-mail and «Выйти» (5.13).
- A script chunk that fails to load (e.g. an old cached app after a deploy) shows the error screen; «Повторить» reloads the page.
- Each case is covered by an e2e test with fault injection (7.2).

## 5. UI and interaction

The main screen is the calendar itself: the secretary selects days with the mouse to add an exhibition and clicks an exhibition to edit it. All UI text is Russian; dates are shown as DD.MM.YYYY or "16–18 марта 2027".

### 5.1 Screens

| Screen | Purpose |
| --- | --- |
| Login (v2.0) | Shown when nobody is signed in: «Войти через Google» (5.13). Replaces the 1.x start screen |
| Start-up error (v2.0) | A start-up step failed or timed out: reason, «Повторить», «Выйти», «Подробнее» (4.10) |
| Invalid data | The data in Firestore fails validation (4.4) |
| Main | Toolbar, calendar preview, warnings panel, event list |
| Event dialog | Add / edit one event |
| Catalogue | Exhibitions, countries, directions and groups (directions and groups from M7), tabs. A modal dialog opened by "Каталог" |
| Settings | The settings of 5.10. A modal dialog opened by "Настройки" |
| Layers | The layer filter of 5.11 (M7). A popover panel opened by "Слои" |
| Logo import | The report of 5.12 (M8). A modal dialog opened from the Exhibitions tab |
| Holidays | Holiday list for the selected year(s). A modal dialog opened by "Праздники" |
| Data | Signed-in e-mail, last save, export / import, «Выйти», app version (v2.0: no folder, no backups list). A modal dialog opened by "Данные" |

### 5.2 Main screen

- **Banners (v2.0):** «Нет связи — изменения не сохраняются» while offline (4.6); the save error banner (4.3); the new-version banner (5.9).
- **Toolbar:** year (number input with ‹ ›), format (4 options, 3.1), "Слои" (M7), "+ Выставка", undo / redo, "Каталог", "Праздники", "Настройки", "Данные", save status, "Печать", "Скачать PDF" (primary).
- **Active filter (M7):** while a layer filter is active, the "Слои" button is highlighted (magenta outline) and a chip next to it shows the same text as the PDF subtitle (3.2) with a "×" that resets the filter ("Показать все").
- **Preview:** the page exactly as printed (3.x), scaled to the window width, minimum 900 px wide with horizontal scroll.
- **Warnings panel:** listed only when present (5.7); clicking a warning opens that event.
- **Event list:** exhibitions of the visible period sorted by start date: colour swatch, name, dates, city, country, held state. Click opens the event dialog. With a layer filter, only matching events are listed.

### 5.3 Selecting days

The selection mode is a setting (5.10). In both modes a range runs in date order and may cross month columns (31 Mar → 2 Apr), selecting over existing events is allowed (creates an overlap), and a click (press and release on one cell, no Shift) on an existing event opens it for editing.

**Click, then Shift+click (`click-shift`, default)**

- Click on an empty day: marks it as the first day. No dialog opens. The day is highlighted (magenta 18 % fill, magenta outline) and a tooltip next to it shows «Shift+щелчок — последний день».
- Shift+click on a day while a first day is marked: the dialog opens for a new event from the first day to this day. Shift+click on the marked day itself gives a one-day event. Shift+click over an event counts as a day, not as an edit.
- Shift+click while no first day is marked: marks that day as the first day.
- Plain click on another empty day: moves the first day there.
- Click on an existing event: opens it for editing and clears the mark.
- Esc clears the mark. So does changing the year or format, or opening any dialog.

**Press and drag (`drag`)**

- Press on a day cell, drag to another day, release: the dialog opens for a new event with these dates.
- While dragging, selected days are highlighted (magenta 18 % fill, magenta outline) and a tooltip shows the range ("31 марта – 2 апреля 2027").
- Click on an empty day: new one-day event.
- Esc during a drag cancels it.

**Both modes**

- Cursor: cell cursor over days, pointer over events.
- Pointer events (mouse, pen, touch). Selection must stay correct after scrolling and resizing. The highlight and the tooltip are never printed.

### 5.4 Event dialog

| Field | Control | Rules |
| --- | --- | --- |
| Exhibition | Combobox over the catalogue, type to search | Required. Picking one prefills city, country, colour. Typing a new name offers "Создать выставку «…»" (adds it to the catalogue with these values) |
| Start, end | Date inputs | Required; end ≥ start (swapped automatically) |
| City | Text with suggestions from earlier events | Optional |
| Country | Select with flag thumbnails | Optional |
| Colour | Colour picker (below) | Required, default from the exhibition |
| Held | Checkbox "Выставка проведена" |  |
| Note | Text area | Internal, not printed |

Buttons: "Сохранить" (Enter), "Отмена" (Esc); in edit mode also "Удалить" and "Копировать на следующий год" (same weekdays a year later, i.e. +364 days, shown for confirmation and editable; every field is copied except "held", which starts unchecked). Delete needs no confirmation dialog because it can be undone; a toast "Удалено. Отменить" appears for 8 s and disappears earlier on the next data change, so it always undoes the delete.

**Colour picker** (event dialog, exhibition form, custom weekend tint), in the style of the Word colour menu:

- Grid of 40 swatches: 10 columns (hues) × 4 rows (tints, lightest at the top), exact hexes in Appendix C. Every cell has a Russian name as tooltip and accessible label (e.g. «Сиреневый, оттенок 2»). The grid is one radio group: arrow keys move between cells, Enter or Space picks.
- «Последние цвета»: a row of up to 8 colours last saved with an event, an exhibition or as the custom weekend tint, newest first, no duplicates, stored in `settings.recentColors` (personal, Decision 33). Hidden while empty.
- «Другой цвет…» opens two sliders below the grid with a live swatch: hue 0–359° and lightness CIE L* 63–95 (step 1), at a fixed chroma C* 30 reduced as far as needed to stay inside sRGB. Every colour it gives is light enough for the black event text. The result is stored as `#RRGGBB`. There is no free hex input.
- The current colour is shown selected if it is in the grid or the recent row; otherwise it opens the sliders at its nearest hue and lightness (lightness clamped to 63–95; picking a slider value replaces it). A stored colour darker than L* 45 (from v1.1 or an import) still shows the contrast warning of Appendix C.

### 5.5 Catalogue

- **Exhibitions tab:** list with logo thumbnail, name, short name, defaults, number of events. Add / edit / delete. Short name is a 4-line text area with a live preview of how it wraps in a 3-day cell.
- **Exhibitions tab (M7):** the form also has «Направление» (select: «Без направления» + the directions in order) and «Группы» (checkboxes, one per group; «Нет групп — добавьте на вкладке «Группы»» when none exist). The list shows the direction and the groups. Creating an exhibition from the event dialog gives it no direction and no groups.
- **Exhibitions tab (M8):** button «Импорт логотипов (ZIP)» (5.12).
- **Countries tab:** list with flag, name. Add / edit (upload a PNG, JPG or SVG flag) / delete. 30 countries preloaded (Appendix A).
- **Directions tab (M7):** list in `order` with name and number of exhibitions. Add, rename, move up / down (buttons, keyboard reachable), delete (with the confirmation of 4.1 when in use). New directions go to the end. None preloaded.
- **Groups tab (M7):** list sorted by name with the number of exhibitions. Add, rename, delete (with the confirmation of 4.1 when in use). None preloaded.

### 5.6 Undo and redo

- Every data change (event, exhibition, country, direction, group, holiday, logo import, import) is one undoable step; the last 20 are kept in memory for the session. Creating an exhibition from the event dialog together with its event is one step. Year and format changes are not undo steps (4.3).
- Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) and toolbar buttons. Undo is saved like any other change. The shortcuts are ignored inside text fields (they keep their own text undo) and while a dialog is open.

### 5.7 Warnings

| Warning | When |
| --- | --- |
| «Текст не помещается» | Fallback step 4 reached (3.6) |
| «Три и более выставки в один день» | A cluster with n ≥ 3 (3.5) |
| «Нет флага» | The event's country has no flag |
| «Нет праздников на год» | No holiday defined in a visible year |

Warnings never block printing. With a layer filter (5.11), the event warnings are computed for the matching events only (the layout of the filtered page); «Нет праздников на год» is not affected by the filter.

### 5.8 Holidays

- Table of the visible years: date, label, delete. Add a row; "Заполнить праздниками Беларуси" generates the default list for a year (Appendix B) without duplicating existing dates.
- The seed written on the first sign-in to an empty database (4.2) holds the holidays for the current year and the next two.

### 5.9 Updates and accessibility

- When a new app version is deployed, a banner offers "Доступна новая версия — Обновить"; it never reloads on its own while a dialog is open.
- All controls reachable by keyboard; visible focus; dialogs trap focus and return it; contrast AA for UI text.

### 5.10 Settings (M6)

A modal dialog «Настройки» opened from the toolbar. Every change applies at once (preview included) and is saved with the data (4.3); it is not an undo step. `weekendTint` and `heldMark` are shared by all users; the other settings are personal (Decision 33). Import brings the settings of the loaded file. The dialog closes with «Закрыть» or Esc.

| Setting | Label | Options (default first) |
| --- | --- | --- |
| `selectionMode` | Выбор дней | «Щелчок и Shift+щелчок» (`click-shift`) · «Протягивание мышью» (`drag`), 5.3 |
| `weekendTint` | Цвет выходных | «Серый» (`grey`, `#EFEFEF`) · «Розовый» (`pink`, `#FCE8F1`) · «Другой…» (custom, picked with the colour picker of 5.4; stored as `#RRGGBB`) |
| `heldMark` | «Отмечать проведённые выставки знаком ✓» (checkbox) | on (`show`) · off (`none`), 3.6 |
| `startup` | При запуске открывать | «Последний год и формат» (`last`) · «Текущий год, формат «Год»» (`current`) |

- `startup: 'current'`: on opening the data, the year is the current calendar year of the computer and the format is `year`. The year is read from the clock in the app layer (store) and passed in; `domain/` and `layout/` never read the clock. Year and format chosen later are still remembered in `lastYear` / `lastFormat`.
- The seed (4.2) has the defaults. A v1 file migrated to v2 gets `weekendTint: 'pink'` (4.5).

### 5.11 Layers (M7)

A panel «Слои» opened from the toolbar (a popover, closed by Esc or a click outside) filters what is shown and printed.

- Three sections of checkboxes: **Направления** (all directions in order, then «Без направления»), **Группы** (all groups by name), **Города** (the distinct cities of all events in the data, trimmed, compared case-insensitively, shown with the spelling of the earliest event, sorted alphabetically; events with an empty city never match a city filter). A section with no entries is shown with a short hint instead.
- Matching: an event matches a section when nothing is checked in it, or when it matches any checked entry (OR): its exhibition's direction (or no direction for «Без направления»), any of its exhibition's groups, its city. An event is shown when it matches every section (AND).
- «Показать все» unchecks everything.
- The filter is stored in `settings.layers` (personal, Decision 33) and restored on the next start. Entries that no longer exist (deleted direction or group, city no longer used) are dropped from it silently.
- The filter applies to the preview, the PDF (with the subtitle of 3.2), the event list (5.2) and the event warnings (5.7). Lanes are computed for the matching events only. The PDF file name does not change.
- Holidays, weekends and the background year are never filtered.

### 5.12 Logo import (M8)

«Импорт логотипов (ZIP)» on the Exhibitions tab picks one `.zip` file (max 50 MB; a larger one shows «Архив больше 50 МБ» and changes nothing).

- Files read: `.png`, `.svg`, `.jpg` and `.jpeg` (case-insensitive extension) at any folder depth; `__MACOSX/` entries, names starting with "." and all other file types are ignored (counted in the report as «пропущено»). A JPG logo is marked in the report: «JPG без прозрачного фона — логотип будет в белой рамке» (approved M8).
- Entry names: with the UTF-8 flag they are UTF-8; without it they are UTF-8 if the bytes are valid UTF-8, otherwise CP866 (`TextDecoder('ibm866')`), as Windows Explorer writes them on a Russian PC (approved M8).
- Matching: the file name without folder and extension is compared to each exhibition's full `name`, both folded as in 4.1 (NFC, trimmed, whitespace collapsed, `toLocaleLowerCase('ru')`, ё = е). The short name is not used. A file that fits several exhibitions (names equal only under the folding) is listed with the reason «Несколько выставок с таким названием: …» and not applied (approved M8).
- Limits against oversized archives (approved M8): an entry whose stated or actual unpacked size is over 20 MB is not read (listed under «Не удалось прочитать»); more than 200 MB unpacked in all refuses the archive («Не удалось открыть архив»). Encrypted entries, unknown compression methods and CRC mismatches are unreadable; ZIP64 and multi-disk archives cannot be opened.
- Each matched image is resized and checked as in 4.1 (max 600 × 300 px, max 200 KB).
- Before anything changes, a report dialog lists:
  - «Будут добавлены» — matched exhibitions that have no logo yet;
  - «Заменят текущий логотип» — matched exhibitions that already have one (old and new thumbnails side by side);
  - «Не найдены выставки для файлов» — files without a matching exhibition;
  - «Файлы подходят к нескольким выставкам» — files that fit several exhibitions, each with its reason;
  - «Несколько файлов для одной выставки» — all such files are skipped;
  - «Не удалось прочитать» — broken images or images over the limit after resizing;
  - «Выставки без логотипа после импорта» — the exhibitions that will still have none.
- «Применить» sets all listed logos in one undo step (5.6); «Отмена» changes nothing. If nothing matches, only «Закрыть» is offered.
- A ZIP that cannot be read shows «Не удалось открыть архив» and changes nothing.

### 5.13 Login and account (v2.0)

- Login screen: heading «Вход» and one button «Войти через Google», which opens the Google popup. While signing in the button shows «Вход…» and is disabled.
- Errors under the button: popup closed «Окно входа закрыто»; popup blocked «Браузер заблокировал окно входа — разрешите всплывающие окна»; no network «Нет связи с сервером»; anything else «Не удалось войти» with the technical details collapsed.
- Signed in but not allowed (not on the allowlist, or the e-mail not verified): the screen «Нет доступа» shows the signed-in e-mail («Вы вошли как …») and «Выйти» (4.10).
- «Выйти» in the Data dialog saves pending changes first. If they cannot be saved (offline, error), it asks «Несохранённые изменения будут потеряны. Выйти?». Signing out clears the local cache (4.6) and shows the login screen.
- The session is shared by the tabs of a browser: after «Выйти» in one tab, every other open tab of the app goes to the login screen too, with «Вы вышли из календаря в другой вкладке» until the next sign-in. Its unsaved changes are lost, as when signing out offline (approved M12).

## 6. Architecture and tech stack

The app is a static React + TypeScript single-page app built by Vite. Three boundaries keep it maintainable: pure domain logic (dates, layout) with no browser or React code, renderers that only draw shapes, and storage behind an interface. Since v2.0 the storage behind that interface is Cloud Firestore, reached through the Firebase JS SDK; there is no server code of our own.

&#91;embedded content: architecture · 8 parts, data flows top to bottom\]

The UI changes data only through the store; the store saves only through the Storage interface (v2.0: Firestore) and signs in only through the Session interface; the preview and the PDF draw the same layout result, and the preview feeds clicks back to the UI.

### 6.1 Stack

| Concern | Choice |
| --- | --- |
| Language | TypeScript, `strict: true`, no `any` without a comment |
| Build | Vite |
| UI | React 19, function components and hooks |
| State | Zustand store with an undo history (20 steps) |
| Validation | zod schemas for the data file |
| PDF | jsPDF |
| ZIP reading (M8) | fflate (MIT, small, no dependencies), for the logo import (5.12) |
| Backend (v2.0) | Firebase Auth + Cloud Firestore through the `firebase` npm package (modular API, persistent local cache) |
| Firebase tooling (v2.0) | `firebase-tools` (emulators, rules deploy), `@firebase/rules-unit-testing`, `firebase-admin` (backup script); dev dependencies only |
| PWA | vite-plugin-pwa, `registerType: 'prompt'` |
| Styling | CSS Modules, design tokens as CSS variables |
| Unit tests | Vitest; emulator tests run inside `firebase emulators:exec` |
| E2E tests | Playwright (Chromium) |
| Lint / format | ESLint (typescript-eslint, react-hooks), Prettier |
| CI / hosting | GitHub Actions → GitHub Pages |

Runtime dependencies beyond these need a reason in the pull request.

### 6.2 Project structure

```
kalendar-vystavok/
  CLAUDE.md                 rules for the coding agent (Appendix D)
  CHANGELOG.md
  README.md                 dev setup, scripts, deploy, Firebase setup
  firebase.json             emulators, rules and the preview hosting (v2.0)
  .java-version             minimum Java of the Firebase emulators, used by CI
  firestore.rules           security rules (4.8)
  .env.production           Firebase web config (not a secret)
  .env.emulator             demo project id and emulator hosts, for tests
  docs/
    SPEC.md                 this specification
    USER_GUIDE.ru.md        short guide for the secretary (Russian)
    RELEASE_2.0.md          rules deploy, console checklist, preview, release day, rollback
    ACCEPTANCE_2.0.ru.md    acceptance test of the preview for Vlad (Russian)
    reference/KALENDAR_2027.pdf
  public/                   icons, manifest assets
  src/
    main.tsx, App.tsx
    domain/                 pure TS, no DOM, no React
      types.ts              entities (4.1)
      dates.ts              ISO dates, ranges, weekdays, Orthodox Easter
      holidays.ts           Belarus defaults (Appendix B)
      segments.ts           events → segments → lanes (3.5)
      validation.ts         business rules (unique names, in-use checks)
    layout/                 pure TS
      pageSpec.ts           formats and geometry (3.1, 3.2)
      textFit.ts            wrapping, fitting, fallback order (3.6)
      layout.ts             data + year + format → LayoutResult
      measure.ts            TextMeasurer interface (font metrics)
    render/
      svg/CalendarSvg.tsx   LayoutResult → SVG preview
      pdf/renderPdf.ts      LayoutResult → jsPDF document
      fonts/                PT Sans Narrow TTF + OFL licence
    storage/
      Storage.ts            interface
      firestoreStorage.ts   Firestore adapter (4.2–4.4)
      firestoreMapping.ts   DataFile <-> documents, save diff, chunks (pure)
      memoryStorage.ts      for tests and demo, same contract
      schema.ts             zod schema of DataFile
      migrations/           v1 → v2 …
      seed.ts               seed data (Appendix A)
    firebase/
      config.ts             env config; emulator only with a demo- project id
      session.ts            Session interface, sign-in errors, connectivity events
      firebaseSession.ts    Firebase Auth sign-in / sign-out (popup), clears the cache
      memorySession.ts      for tests and demo, same contract
      app.ts                Firebase app, Auth, Firestore (persistent cache) → session + storage
    state/
      store.ts              Zustand store, actions, undo history
      autosave.ts
      startup.ts            start-up steps with timeouts (4.10)
      connectivity.ts       offline and back online (4.6)
      lazyBackend.ts        the Firebase chunk, loaded once for session and storage
    ui/
      toolbar/, calendar/, dialogs/, catalogue/, holidays/, data/, common/,
      settings/ (M6), layers/ (M7), login/ (v2.0)
    i18n/ru.ts              all UI strings
  scripts/
    backupFirestore.ts      backup script, run by the private repo's workflow (4.9)
    stagePreview.ts         stages dist/ for the preview channel (6.4)
  .github/workflows/
    ci.yml
    rollback.yml            redeploys a release tag to Pages, by hand (6.4)
  docs/backup-workflow.yml  template for the private backup repo (4.9)
  tests/
    unit/                   mirrors src/domain, src/layout, src/storage
    firebase/               emulator tests: rules, Firestore adapter, backup script
    e2e/                    Playwright specs; e2e/emulator/ against the emulators
    fixtures/               data files incl. old schema versions
```

### 6.3 Key interfaces

```ts
// layout output: everything is in mm, origin top-left
type Shape =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; fill: string }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: string; width: number }
  | { kind: 'text'; x: number; y: number; text: string; size: number; bold: boolean;
      color: string; rotate: 0 | 90; align: 'left' | 'right' | 'center'; clip?: Rect }
  | { kind: 'image'; x: number; y: number; w: number; h: number; image: ImageData; border: boolean }
  | { kind: 'path'; points: { x: number; y: number }[]; stroke: string; width: number; clip?: Rect };
// text: (x, y) is on the baseline; align says which end of the text the anchor is; rotate 90 turns
//   the text 90° counter-clockwise around the anchor (reads bottom to top).
// clip: optional rectangle { x, y, w, h } in page coordinates that limits drawing (fallback step 4, 3.6).
// path: open polyline with round caps and joins; used for the held check mark (3.6).

type LayoutResult = {
  page: { w: number; h: number; formatId: FormatId; title: string };
  shapes: Shape[];                       // in drawing order
  grid: GridGeometry;                    // for hit-testing day cells
  hits: { eventId: Id; x: number; y: number; w: number; h: number }[];
  warnings: Warning[];
};

function layoutCalendar(input: {
  data: DataFile; year: number; format: FormatId; exportDate: ISODate; measurer: TextMeasurer;
}): LayoutResult;

// The layout reads the weekend tint, the held mark (M6) and the layer filter (M7) from
// data.settings, so the preview and the PDF always follow the same settings.

interface TextMeasurer { width(text: string, size: number, bold: boolean): number }
// production: canvas measureText with the loaded font; tests: fontkit-based measurer on the same TTF

interface Storage {
  load(): Promise<LoadResult>;                  // { data, readOnly: 'newerVersion' | null, migratedFrom,
                                                //   fromCache } — fromCache: read from the local
                                                //   cache because the server is unreachable (4.6)
                                                // throws DataFileError ('invalid' with the raw
                                                // documents | 'newer') or StorageError ('offline' |
                                                // 'denied' | 'failed')
  save(data: DataFile, options?: { force?: boolean }): Promise<void>;
                                                // revision-checked transaction(s) (4.3); throws
                                                // ExternalChangeError unless force. A forced save
                                                // also works before a successful load (writing an
                                                // imported file over invalid data, 4.4)
  checkConnection(): Promise<boolean>;          // reads data/main from the server: true when it
                                                // answers, false when unreachable (4.6)
  seedIfEmpty(build: () => Promise<DataFile>): Promise<'seeded' | 'exists'>;  // 4.2
  savePersonal(settings: PersonalSettings): Promise<void>;  // users/{uid}, no revision (4.3)
  info(): { lastSavedAt: number | null; revision: number | null };
}

interface Session {                             // Firebase Auth (4.8, 5.13)
  restore(): Promise<{ uid: string; email: string } | null>; // remembered session, or null
  signIn(): Promise<{ uid: string; email: string }>;          // Google popup; throws SignInError
  signOut(): Promise<{ cacheCleared: boolean }>; // also clears the local cache (4.6); false: it
                                                //   could not, the login screen says so
  onSignedOut(listener: () => void): () => void; // the session ended elsewhere, e.g. «Выйти» in
                                                //   another tab (5.13)
  onConnectivity(listener: (online: boolean) => void): () => void;
}
// Firestore and memory adapters share the contract; memoryStorage simulates other users'
// saves (revision bump) and offline for unit and UI e2e tests. Removed in v2.0: status /
// connect / backups / forget and the folder adapters.
```

The layout must be deterministic: the same input gives the same shapes, so it can be unit-tested without a browser.

### 6.4 Build, CI and deployment

- Scripts: `dev`, `build`, `preview`, `test`, `test:e2e`, `lint`, `typecheck`, `format`.
- CI on every push and pull request: install → lint → typecheck → unit tests → emulator tests (rules, adapter; Java 25 or newer, required by firebase-tools) → build → e2e against the build (UI flows with `memoryStorage`, storage, login and offline flows against the emulators with a build in `emulator` mode).
- On `main`, after CI passes: deploy `dist/` to GitHub Pages. Vite `base` = `/kalendar-vystavok/`.
- The app version comes from `package.json` and is shown in the Data screen and the footer.
- Dependabot for npm and GitHub Actions, weekly.
- v2.0: the production build reads `.env.production`; the `emulator` build reads `.env.emulator` and refuses any project id not starting with `demo-`. Security rules are deployed by hand (`npm run deploy:rules`), not by CI. Off-site backup workflow: 4.9.
- Java: the minimum version is stated once in the README and pinned in `.java-version`, which CI installs.
- Releases: every release merged into `main` is tagged `vX.Y.Z`. Rollback: the manual workflow `rollback.yml` builds an existing release tag and deploys it to Pages without the tests (they ran at its release); then the release is reverted on `main` (`docs/RELEASE_2.0.md`).
- Preview (2.0 only, approved M12): `npm run deploy:preview`, by hand from a clean `release/2.0`, deploys the production build under the same base path to the Firebase Hosting preview channel `preview` of the real project (30 days; its domain is an authorized domain of Firebase Auth while it exists). It is deleted after the release.

## 7. Quality

The app must never lose data, must print exactly what the preview shows, and must stay responsive with a decade of data.

### 7.1 Non-functional requirements

| Area | Requirement |
| --- | --- |
| Data safety | No data loss on crash, closed tab, failed write or lost connection (4.3, 4.6); concurrent saves never overwrite silently (4.3); every destructive action undoable; weekly off-site backup (4.9) |
| Privacy | Network requests only to the app host (GitHub Pages; before the 2.0 release also the preview channel, 6.4) and the project's Firebase endpoints (Auth, Firestore); no analytics, no external fonts or CDNs at runtime. Data only in the Firebase project (`europe-central2`), readable by allowlisted accounts only (4.8) |
| Offline | After the first visit and sign-in, the app opens with no network and shows the last loaded data read-only; PDF, print and export work (4.6) |
| Browsers | Current Chrome and Edge on Windows 10/11 (last 2 major versions) |
| Performance | Layout + preview of a year with 200 events < 200 ms; PDF export < 3 s; app start (session restore and load included) < 3 s on a typical office PC and connection |
| Data size | Works with 10 years of data (2 000 events, 300 exhibitions with logos) |
| Accessibility | Keyboard-only use possible; WCAG AA contrast for UI; dialogs announced to screen readers |
| Robustness | Invalid or partial input never crashes the app; errors shown in Russian with a next step; start-up never hangs (4.10) |

### 7.2 Testing strategy

**Unit tests (Vitest)**, run in CI, coverage ≥ 90 % lines for `domain/`, `layout/`, `storage/` (the Firestore adapter is covered by the emulator tests):

- Dates: month lengths, leap years, ISO parsing, ranges across months and years.
- Orthodox Easter for 2020–2035 against a known table; Radunitsa = Easter + 9 days.
- Segments and lanes: no overlap, two overlaps, chains (A overlaps B, B overlaps C), three at once, month and year boundaries, events outside the page.
- Text fitting: each fallback step reached with a constructed case; held "✓" never on its own line; manual line breaks.
- Layout invariants: no text shape inside a number zone; all shapes inside the page; same input gives identical output.
- Schema validation and every migration with fixtures; seed data valid.
- Store: each action and undo / redo of it.
- M6: weekend fill per tint setting (and a labelled holiday still replacing it); no ✓ path and no reserved width with `heldMark: 'none'`; every grid colour and every slider output a valid hex with L* ≥ 63; recent colours (order, no duplicates, max 8); the click-shift rules of 5.3 as a pure function; startup modes; migration v1 → v2 with a v1 fixture.
- M7: layer matching (OR within, AND between sections, «Без направления», empty city); stale filter entries dropped; subtitle text, singular and plural labels, shrink and "…"; delete direction / group clears references in one step; migration v2 → v3 with a v2 fixture.
- M8: file-name matching (case, whitespace, ё / е, NFC, folders, extensions, ignored entries); entry-name decoding (UTF-8 flag, valid UTF-8, CP866) with a fixture archive; size limits; report categories incl. duplicates, ambiguous names and failures; apply is one undo step; nothing changes on cancel; no source file inserts markup.
- v2.0 (pure): `DataFile` ↔ documents and back; save diff (added, changed, removed images); chunking limits; orphan documents ignored; size guard; start-up steps and timeouts with fake timers; offline state transitions.

**Emulator tests (v2.0)**, Firebase Emulator Suite (Auth + Firestore), project id `demo-kalendar`, run by `npm run test:firebase` in `check` and CI; a guard fails any test whose project id does not start with `demo-`:

- Rules: signed-out users denied on every path; non-Google sign-in, unverified e-mail and e-mails not on the allowlist denied; allowlist matched in lower case; members read and write `data`, `countries`, `logos`; `users/{uid}` only for its owner; `allowlist` and unknown paths denied for everyone.
- Adapter: load / save round trip with flags and logos; personal settings per user, written without a revision and never conflicting; conflict when another client saved; force overwrite; split saves; seed written exactly once when two clients race; invalid main document → `DataFileError`; offline → `StorageError('offline')`.
- Backup script: exports `data`, `countries`, `logos` and `users`, never `allowlist`, and writes a `DataFile` that the app's schema accepts.

**End-to-end tests (Playwright)** against the production build, run by `npm run test:e2e` inside `firebase emulators:exec` (so they need Java too), with `memoryStorage` injected through a test flag (`window.__KALENDAR_TEST__ = { storage: 'memory' }`, set by an init script; not reachable from a URL). Since v2.0, storage, login and offline flows run against the emulators with a second build in `emulator` mode (`dist-emulator/`, its own port, one worker, as the specs share one database); start-up faults (4.10) are injected through the test flag on `memoryStorage`. One test drives the Auth emulator's Google popup; the others sign in through a test-flag hook with an emulator Google credential:

- Create an event by dragging 3 days; it appears in the preview and the list.
- Drag across a month boundary.
- Edit by clicking an event; mark as held; "✓" appears.
- Delete, then undo from the toast.
- Copy to next year.
- Add an exhibition with a logo and a country with a flag (file upload).
- Each format renders; "Скачать PDF" downloads a file whose page size matches 3.1 and whose text includes the event names (checked with a PDF parser, not pixels).
- v2.0 storage: sign in, autosave, reload keeps the data; first sign-in on an empty database seeds once; a second user sees the first user's saved changes after a reload; conflict → reload / overwrite; invalid data → «Загрузить из файла»; export, and import with the automatic download first; a 1.x export imports and prints as before.
- v2.0 login: Google popup sign-in; closed popup; a non-allowlisted account sees «Нет доступа» with its e-mail and «Выйти»; two users keep their own year, format and filter without conflicts; sign out clears the cache and shows the login screen; with two tabs open, «Выйти» in one clears the cache and sends the other to the login screen with its notice; a cache that cannot be cleared shows its notice (memory flag).
- v2.0 offline: after loading, network off → banner, editing disabled, PDF works; network back → pending changes saved; start-up offline → cached data read-only; start-up offline with no cache → error with «Повторить».
- v2.0 start-up: each step failing or timing out ends on the error screen with a way out, never on «Загрузка…».
- PWA: after the first load, reload with network off still opens the app (M5).
- M6: create events with click and Shift+click (range, one day, moving the first day, Esc); the same flows with `drag` chosen in the settings; settings survive a reload; weekend tint and the hidden ✓ in the downloaded PDF; startup `current`; colour grid, recent row and sliders by mouse and keyboard.
- M7: add directions and groups, assign them in the exhibition form, filter with «Слои»; the preview, list, warnings and PDF (subtitle text) follow the filter; the filter survives a reload; «Показать все».
- M8: import a ZIP of logos, check the report, apply, undo in one step; cancel changes nothing; unreadable and too large archives; CP866 names; an SVG with scripts (ZIP and single upload) never runs.

**Manual checks before each release:** print one A3 and one A4 page on the office printer; open the app and sign in on the secretary's PC (from 2.0 also on Vlad's). For 2.0 also Vlad's acceptance test on the preview (`docs/ACCEPTANCE_2.0.ru.md`).

**Postponed:** visual snapshot tests of the PDF (Appendix E).

## 8. Milestones

The agent builds the app in milestones, in order (M0–M5 up to 1.0, M6–M8 for the v1.2 additions, M9–M12 for 2.0); each ends with a green CI run, a deployed build and a short demo note in `CHANGELOG.md`. The agent stops after each milestone for review. `release/2.0` is the integration branch (CI, no deploy): each of M9–M12 is a pull request into it, while `main` stays on 1.x for hotfixes. The M12 cutover merges `release/2.0` into `main`, which deploys 2.0.

### M0 — Project skeleton

- [ ] Vite + React + TypeScript project with the structure of 6.2, ESLint, Prettier, Vitest, Playwright.
- [ ] GitHub Actions CI (6.4) and deployment to GitHub Pages; the deployed page shows the app name and version.
- [ ] `CLAUDE.md`, `README.md`, `docs/SPEC.md`, `CHANGELOG.md` in place.

### M1 — Domain and layout engine

- [ ] `domain/` and `layout/` implemented per 3.x with the unit tests of 7.2.
- [ ] Read-only SVG preview of the seed data for all four formats.
- [ ] Side by side with the reference PDF, the 2027 year view has the same events in the same cells.

### M2 — PDF export

- [ ] "Скачать PDF" and "Печать" per 3.7, fonts embedded, text selectable.
- [ ] E2E test checks page size and event names in the PDF.
- [ ] Printed A3 and A4 test pages approved by Aleks.

### M3 — Storage

- [ ] Start screen, data folder create / open, permission flow (4.2).
- [ ] Autosave, atomic write, backups, external change check, error handling (4.3).
- [ ] Validation, migrations framework, Web Lock, export / import (4.4–4.7).
- [ ] Seed data (incl. flags) loaded with a dynamic import, only when a new data folder is created, to keep it out of the main bundle.

### M4 — Editing

- [ ] Day selection (5.3), event dialog (5.4), catalogue (5.5), holidays (5.8).
- [ ] Undo / redo and the delete toast (5.6).
- [ ] Warnings panel (5.7); all e2e flows of 7.2 pass (the offline flow comes with the PWA in M5).

### M5 — Release 1.0

- [ ] PWA: installable, offline, update banner (5.9).
- [ ] Accessibility and performance checks of 7.1 pass.
- [ ] `docs/USER_GUIDE.ru.md`: install, first run, add / edit / print, backups.
- [ ] Version 1.0.0 tagged and deployed; secretary's PC set up and a real calendar printed.

### M6 — Settings and colours (1.2.0)

- [ ] Schema v2 with the settings of 5.10; migration v1 → v2 (`weekendTint: 'pink'`) with a fixture test; new data folders get the defaults.
- [ ] «Настройки» dialog (5.10): selection mode, weekend tint (grey, pink, custom), held mark, startup; changes apply at once, are saved and are not undo steps.
- [ ] Day selection with click and Shift+click (5.3) as default; press and drag still available.
- [ ] Colour picker (5.4, Appendix C): 40-colour grid, recent colours, light-only sliders; used in the event dialog, the exhibition form and the settings.
- [ ] Unit and e2e tests of 7.2 for M6; `docs/USER_GUIDE.ru.md` updated (selecting days, settings).
- [ ] Version 1.2.0 tagged and deployed; the secretary's existing file opens migrated and prints as before.

### M7 — Directions, groups and layers (1.3.0)

- [ ] Schema v3 (4.1): directions, groups, `directionId`, `groupIds`, `settings.layers`; migration v2 → v3 with a fixture test.
- [ ] Catalogue tabs «Направления» and «Группы»; direction and groups in the exhibition form (5.5); delete with confirmation clears references in one undo step.
- [ ] «Слои» panel (5.11); the active filter shown in the toolbar (5.2) and remembered.
- [ ] The filter applies to the preview, the PDF (subtitle, 3.2), the event list and the warnings.
- [ ] Unit and e2e tests of 7.2 for M7; user guide updated.
- [ ] Version 1.3.0 tagged and deployed; a filtered A3 and A4 page printed and approved by Aleks.

### M8 — Logo import (1.4.0)

- [ ] «Импорт логотипов (ZIP)» (5.12) with `fflate`; matching, resizing and the report before applying.
- [ ] Apply is one undo step; cancel changes nothing; unreadable archives handled.
- [ ] Unit and e2e tests of 7.2 for M8; user guide updated.
- [ ] Version 1.4.0 tagged and deployed; tested with a real ZIP of the company's logos.

### M9 — Firebase foundation and security (2.0, branch `release/2.0`)

- [ ] Runtime dependency `firebase`; dev dependencies `firebase-tools`, `@firebase/rules-unit-testing`.
- [ ] `.env.production` (web config, committed) and `.env.emulator` (`demo-kalendar`); `src/firebase/config.ts` refuses emulator mode unless the project id starts with `demo-`.
- [ ] `firebase.json`, `firestore.rules` per 4.8 with the rules tests of 7.2; scripts `emulators`, `test:firebase` (part of `check`), `deploy:rules`.
- [ ] CI runs the emulator tests (Java 25).
- [ ] `public/firebase-check.html` and its service-worker and precache exceptions removed.
- [ ] Accepted when: `npm run check` and CI are green; no test reads `.env.production`; the rules deny everything outside 4.8.
- [ ] Aleks: Google provider on, Email/Password off, allowlist documents created, rules deployed.

### M10 — Firestore storage adapter

- [ ] Storage and Session interfaces of 6.3; `firestoreStorage.ts` and pure `firestoreMapping.ts` (4.2–4.4) incl. the settings split (`users/{uid}`); `memoryStorage` on the new contract.
- [ ] Revision-checked save transactions with image diff and split saves; the existing conflict dialog with the new texts (4.3); seed once on an empty database (4.2).
- [ ] File System Access adapter, folder storage, backup policy, backups list, Web Lock and their strings removed.
- [ ] Import with the automatic download first (4.7).
- [ ] Accepted when: the pure and emulator tests of 7.2 for the adapter pass; store tests pass on `memoryStorage`; a 1.x fixture imports.

### M11 — Login, start-up and offline

- [ ] Login screen with the Google popup and «Выйти» (5.13); «Нет доступа» with the signed-in e-mail.
- [ ] Start-up steps with timeouts and the error screen (4.10); invalid data screen (4.4). Closes issue #19.
- [ ] Offline read-only mode with the banner, cache and resave on reconnect (4.6); sign-out clears the cache.
- [ ] E2E build in `emulator` mode; CI runs the e2e flows of 7.2 for v2.0 against the emulators.
- [ ] Accepted when: every v2.0 e2e flow of 7.2 passes in CI; no start-up path stays on «Загрузка…».

### M12 — Data screen, backups, release 2.0.0

- [ ] Data dialog per 5.1; `docs/USER_GUIDE.ru.md` (sign-in, offline, export / import, moving from 1.x); README (Firebase setup, allowlist, rules deploy, emulators, backup repo set-up).
- [ ] Backup script and `docs/backup-workflow.yml` (4.9); script tested on the emulator; the workflow installed in the private repo and run once by hand.
- [ ] Rollback first: tag `v1.4.0`; the `rollback.yml` workflow on `main`, tested once with `v1.4.0` (a no-op while 1.4.0 is live).
- [ ] Rules deployed by hand and the console checklist done (`docs/RELEASE_2.0.md`); preview of `release/2.0` on the Firebase Hosting channel (version `2.0.0-rc.1`); Vlad's acceptance test passed (`docs/ACCEPTANCE_2.0.ru.md`).
- [ ] Sign-out: the notice when the cache cannot be cleared; other tabs follow a sign-out (4.6, 5.13).
- [ ] Cutover by the release-day runbook (`docs/RELEASE_2.0.md`): the secretary exports from 1.x; Aleks adds the Pages host to the authorized domains; `release/2.0` merged into `main`; tag `v2.0.0`; the 1.x export is imported; the preview channel is deleted.
- [ ] Version 2.0.0 tagged and deployed; the secretary and Vlad sign in on their PCs; A3 and A4 pages printed as before.

### Definition of done (every milestone)

- [ ] Lint, typecheck, unit and e2e tests green in CI.
- [ ] No `TODO` without an issue link; no console errors in the app.
- [ ] Spec updated if behaviour differs from it (with Aleks's approval).
- [ ] `CHANGELOG.md` entry written.

## Appendix A — Seed data

Events read from the reference PDF; the agent verifies each date and text against `docs/reference/KALENDAR_2027.pdf` in M1. The reference spells "Траспорт"; the seed uses the correct "Транспорт".

| Exhibition | Start | End | City (as printed) | Country | Colour |
| --- | --- | --- | --- | --- | --- |
| ТрансРоссия | 16.03.2027 | 18.03.2027 | Москва | Россия | Сиреневый |
| Транспорт и Логистика форум | 31.03.2027 | 02.04.2027 | СПб | Россия | Светло-сиреневый |
| Transport logistic | 26.04.2027 | 29.04.2027 | Мюнхен | Германия | Серый |
| ЛогистикаЭкспо | 25.05.2027 | 28.05.2027 | Москва | Россия | Сиреневый |
| TransLogistica Caspian | 02.06.2027 | 04.06.2027 | Baku | Азербайджан | Серый |
| CeMAT Asia | 03.06.2027 | 05.06.2027 | Китай | Китай | Тёмно-серый |
| Транспорт и Логистика | 13.10.2027 | 15.10.2027 | Астана | Казахстан | Голубой |
| TransLogistica | 09.11.2027 | 11.11.2027 | Ташкент | Узбекистан | Голубой |
| Транспорт России | 17.11.2027 | 19.11.2027 | Москва | Россия | Светло-сиреневый |

Each row also creates its catalogue exhibition (short name = name, defaults = this row, no logo).

**Countries preloaded (30)**, flags from the `flag-icons` package (MIT), bundled at build time: Россия, Беларусь, Казахстан, Узбекистан, Азербайджан, Китай, Германия, Турция, ОАЭ, Кыргызстан, Армения, Грузия, Таджикистан, Туркменистан, Польша, Литва, Латвия, Италия, Франция, Испания, Нидерланды, Индия, Иран, Сербия, Египет, Вьетнам, США, Великобритания, Монголия, Саудовская Аравия.

## Appendix B — Default holidays (Belarus)

| Date | Label printed |
| --- | --- |
| 1 Jan, 2 Jan, 7 Jan | — |
| 8 Mar | — |
| Orthodox Easter (Sunday) | Пасха |
| Radunitsa (Easter + 9 days, Tuesday) | Радуница |
| 1 May, 9 May | — |
| 3 Jul | — |
| 7 Nov | 7 ноября |
| 25 Dec | — |

"—" = the number turns magenta, no label. For 2027: Easter 2 May, Radunitsa 11 May (matches the reference).

## Appendix C — Palette

**Colour grid (M6).** 10 hues × 4 tints; tint 1 is the lightest (top row of the picker). Cell names are «<hue>, оттенок N». Every cell has CIE L* ≥ 63, the same lower limit as the custom colour (lowest: Красный 4, L* 63.2).

| Hue (id) | Tint 1 | Tint 2 | Tint 3 | Tint 4 |
| --- | --- | --- | --- | --- |
| Серый (`grey`) | `#EFEFEF` | `#D2D2D2` | `#B8B8B8` | `#9C9C9C` |
| Красный (`red`) | `#FADDD8` | `#F5BCB2` | `#EF9A8C` | `#E87967` |
| Оранжевый (`orange`) | `#FCE8D2` | `#F8D2A6` | `#F4BA7A` | `#EFA152` |
| Жёлтый (`yellow`) | `#FBF3D1` | `#F7E8A4` | `#F2DB76` | `#EBCB4A` |
| Зелёный (`green`) | `#E6F4E3` | `#CDE8C8` | `#B0D9A9` | `#92C98A` |
| Бирюзовый (`turquoise`) | `#DFF2EF` | `#BFE6E0` | `#9ED8CF` | `#7BC9BD` |
| Голубой (`blue`) | `#E7F4FA` | `#CFE8F5` | `#B2D8EE` | `#93C5E6` |
| Сиреневый (`lilac`) | `#F1EEFB` | `#E4DFF6` | `#CCC3EB` | `#B3A7E0` |
| Фиолетовый (`violet`) | `#F2E3F5` | `#E5C8EB` | `#D6ABDF` | `#C78ED3` |
| Розовый (`pink`) | `#FBE5EB` | `#F6CBD6` | `#EFADBF` | `#E68FA8` |

**Named colours of v1.1** (used by the seed data, Appendix A). All ten are cells of the grid, so existing data keeps its colours and they show as selected:

| Name | Hex | Grid cell |
| --- | --- | --- |
| Сиреневый | `#B3A7E0` | Сиреневый 4 |
| Светло-сиреневый | `#E4DFF6` | Сиреневый 2 |
| Голубой | `#CFE8F5` | Голубой 2 |
| Серый | `#D2D2D2` | Серый 2 |
| Тёмно-серый | `#9C9C9C` | Серый 4 |
| Розовый | `#F6CBD6` | Розовый 2 |
| Зелёный | `#CDE8C8` | Зелёный 2 |
| Жёлтый | `#F7E8A4` | Жёлтый 2 |
| Оранжевый | `#F8D2A6` | Оранжевый 2 |
| Бирюзовый | `#BFE6E0` | Бирюзовый 2 |

**Custom colour (M6).** Hue 0–359°, lightness L* 63–95, chroma C* 30 in CIE LCh(ab) (D65), reduced until the colour fits in sRGB, then rounded to `#RRGGBB`; if rounding takes it below L* 63, the lightest neighbouring hex is used, so the result is always ≥ 63 (5.4).

Event text is always `#151515`; a stored colour darker than CIE lightness L* 45 (of 100) shows a contrast warning in the dialog. All grid colours and all custom colours are lighter than that; only colours from v1.1 files or imports can be darker.

## Appendix D — CLAUDE.md for the coding agent

```markdown
# Kalendar vystavok — agent rules

## Source of truth
- docs/SPEC.md is the specification. Follow it exactly. If something is unclear or seems wrong, stop and ask; do not guess.
- Work milestone by milestone (SPEC §8). Stop after each milestone and report: what was done, how it was tested, what is open.

## Commands
- npm run dev | build | preview | test | test:e2e | lint | typecheck | format
- Before every commit: lint, typecheck, test must pass.

## Architecture rules
- src/domain and src/layout are pure TypeScript: no DOM, no React, no browser APIs, no Date.now(). Inject the export date and the TextMeasurer.
- Renderers (svg, pdf) only draw a LayoutResult; they never compute layout.
- UI code reaches data only through the store; the store reaches stored data (Firestore) only through the Storage interface.
- All UI strings live in src/i18n/ru.ts. No Russian text elsewhere in code; code and comments in English.
- Dates are ISO strings (YYYY-MM-DD) in data and domain code; never use local-time Date getters for calendar logic.

## Code style
- TypeScript strict. No any, no non-null assertions without a comment.
- Small pure functions with unit tests; one component per file.
- No new runtime dependency without stating why in the commit message.

## Tests
- Every bug fix starts with a failing test.
- Every schema change needs a migration + fixture test.
- Layout changes: add or update unit tests for the affected rule (SPEC §3).

## Git
- Conventional commits (feat:, fix:, test:, docs:, chore:).
- Update CHANGELOG.md in each milestone.
```

## Appendix E — Backlog (not in v1.0)

- Visual snapshot tests of the PDF output.
- "Dates not confirmed" mark (the rotated "2026" in the reference).
- Marking working Saturdays and moved days off.
- Live updates of other users' changes (Firestore listener).
- Hiding held events from the printout as an option.
- Copying a whole year of events at once.
- CMYK / print-shop PDF.
- Upgrade to TypeScript 7 when typescript-eslint supports it.
- Per-day lane width: an event uses the full column width on days it is alone (as in the reference), instead of the equal split of 3.5. Pending user feedback.
