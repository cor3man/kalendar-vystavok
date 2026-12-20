# Release 2.0 — preview, cutover and rollback

For Aleks. In order: (1) deploy the security rules, (2) console checklist, (3) preview deployment and
Vlad's acceptance test ([ACCEPTANCE_2.0.ru.md](ACCEPTANCE_2.0.ru.md)), (4) off-site backups,
(5) release day, (6) rollback if needed. Sections 1–4 come before the release; the live 1.4 app
(GitHub Pages) is untouched until section 5.

Facts this plan relies on:

- 2.0 and 1.4 never share data. 2.0 keeps everything in Firestore; 1.4 keeps it in a folder on the
  PC, which 2.0 never reads, writes or forgets (its remembered folder handle stays in the browser).
- The preview and the released app use **the same Firestore database**. Data created while testing
  the preview stays until the release-day import replaces it.
- A 2.0 export («Данные» → «Экспорт») imports into 1.4: both are schema v3. Checked on 2026-12-20
  by parsing a 2.0 export, logos included, with the `v1.4.0` import code: accepted, and the result
  is identical to the file.

## 1. Deploy the security rules

Until this is done, the project still has the temporary connectivity-check rule. Deploy before
anyone signs in on the preview.

1. `npx firebase login` with the Google account that owns `vlads-calendar`.
2. `npx firebase projects:list` shows `vlads-calendar`.
3. On a clean checkout of `release/2.0`: `npm run deploy:rules`. It deploys only `firestore.rules`
   (`--only firestore:rules`) and touches nothing else.
4. Check in the console: Firestore Database → **Rules** shows the rules of `firestore.rules`
   (`isMember()`, no connectivity-check rule) with today's publish time.
5. Rules → **Rules Playground**:
   - `get` `/data/main`, not authenticated → **denied**.
   - `get` `/allowlist/<your e-mail>`, authenticated → **denied** (never readable).
   - `get` `/data/main`, authenticated, provider `google.com`, with your e-mail (lower case, on the
     allowlist after step 2, verified) → **allowed**.

Re-run `npm run deploy:rules` whenever `firestore.rules` changes. CI never deploys rules.

## 2. Firebase console checklist

Project `vlads-calendar`. Tick each item.

Authentication

- [ ] Sign-in method → **Google**: enabled, with a project support e-mail.
- [ ] Sign-in method → **Email/Password**: disabled (also "Email link").
- [ ] Users → delete the **check user** from the connectivity check (any user other than the
      three real accounts).
- [ ] Settings → Authorized domains: `localhost`, `vlads-calendar.firebaseapp.com`,
      `vlads-calendar.web.app` (defaults) plus the **preview channel domain** after its first
      deploy (section 3). `cor3man.github.io` is added on release day (section 5).

Firestore

- [ ] Location is `europe-central2` (Firestore → Settings).
- [ ] `allowlist` collection with three documents. Each **document ID is the e-mail in lower
      case**, no fields: the secretary's, Vlad's and Aleks's Google addresses. Check for typos
      and capital letters: a wrong ID means «Нет доступа».
- [ ] No other collections from the connectivity check (delete test documents; leave
      `allowlist`). `data`, `countries`, `logos` and `users` appear after the first sign-in.

Hosting

- [ ] Hosting → **Get started** once (creates the default site; nothing needs to be deployed to
      it).

Google Cloud (only if the API key is restricted)

- [ ] APIs & Services → Credentials → the browser key: if it has an HTTP-referrer restriction, add
      the preview domain and `cor3man.github.io/*`. Unrestricted is fine: access is guarded by
      Auth and the rules.

## 3. Preview of release/2.0

A Firebase Hosting **preview channel** of the real project, deployed by hand. It serves the same
production build as GitHub Pages, under the same path (`/kalendar-vystavok/`; `/` redirects
there), and expires after 30 days.

```sh
git switch release/2.0 && git pull     # clean tree; the script refuses anything else
npm ci
npm run deploy:preview                  # build, stage dist-preview/, deploy channel "preview"
```

The command prints the channel URL, `https://vlads-calendar--preview-<hash>.web.app`. The domain
stays the same for this channel on every redeploy.

1. First deploy only: add `vlads-calendar--preview-<hash>.web.app` to Authentication → Authorized
   domains (without `https://`). Without it the Google popup fails with «Не удалось войти»
   (`auth/unauthorized-domain`).
2. Sign in yourself first: the empty database is seeded once (Appendix A data).
3. Import a real 1.4 export, then send Vlad the URL and [ACCEPTANCE_2.0.ru.md](ACCEPTANCE_2.0.ru.md).
4. After a fix on `release/2.0`, run `npm run deploy:preview` again. Open previews show «Доступна
   новая версия» within an hour, or on reload.

The preview shows version `2.0.0-rc.1` in «Данные». Running past 30 days: redeploy, which resets
the expiry.

## 4. Off-site backups (before the release)

Set up and proven before release day, so 2.0 never runs a week without a backup (SPEC 4.9). It
needs data in Firestore: do it after section 3 (your sign-in and the 1.4 import on the preview).

1. **Private repo.** Create a private GitHub repo, e.g. `kalendar-backup` (not this public one:
   GitHub disables schedules in public repos after 60 days without activity).
2. **Service account.** Google Cloud console of `vlads-calendar` → IAM & Admin → Service accounts →
   Create: `firestore-backup`, the single role **Cloud Datastore Viewer** (read-only). Its Keys tab
   → Add key → JSON: a key file is downloaded.
3. **Secret.** In the backup repo: Settings → Secrets and variables → Actions → New repository
   secret `FIREBASE_SERVICE_ACCOUNT` = the whole content of the key file. Then delete the key file
   from your PC (and the recycle bin). The key never goes into this repo or a chat.
4. **Workflow.** Copy [backup-workflow.yml](backup-workflow.yml) to `.github/workflows/backup.yml` in
   the backup repo and commit it.
5. **First run, by hand.** Actions → Firestore backup → Run workflow, with **ref `release/2.0`**:
   no release tag contains the backup script yet (the newest is `v1.4.0`), so the scheduled run
   would fail until `v2.0.0` exists.
6. **Check the result.**
   - [ ] The run is green, and its log names `release/2.0` and the written files, never the key.
   - [ ] The backup repo has a new commit "Backup <date> (app release/2.0)" with
         `firestore/data.json`, `countries.json`, `logos.json`, `users.json` and
         `firestore/kalendar-data_<date>.json`.
   - [ ] `allowlist` and the allowed e-mails appear in none of the files.
   - [ ] Download `kalendar-data_<date>.json` and, on the preview, «Данные» → «Импорт»: the summary
         shows the same counts as the data you imported in section 3. Cancel at the summary, or
         import: it is the same data.
7. **Failure notice.** GitHub e-mails the repo owner when a run fails. Check that Settings →
   Notifications → Actions is set to "Only notify for failed workflows" (or more).

From the release on, the schedule (Mondays 03:00 UTC) uses the newest tag, `v2.0.0`; release-day
step 11 confirms that once.

## 5. Release day

Preconditions: Vlad's acceptance passed; sections 1–2 done; the rollback workflow is on `main`
and was tested (section 6); off-site backups run (section 4).

| #   | Who             | Step                                                                                                                                                                     | Check                                                             |
| --- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| 1   | Secretary       | In 1.4: «Данные» → «Экспорт». Send the file to Aleks, keep a copy. **No more edits in 1.4** from now on: they would not reach 2.0                                        | File `kalendar-data_YYYY-MM-DD.json` received                     |
| 2   | Aleks           | PR into `release/2.0`: `npm version 2.0.0 --no-git-tag-version`, CHANGELOG `[Unreleased]` → `[2.0.0] — <date>`. Merge after CI                                           | `package.json` says 2.0.0                                         |
| 3   | Aleks           | Authentication → Authorized domains: add `cor3man.github.io`                                                                                                             | Listed                                                            |
| 4   | Aleks           | PR `release/2.0` → `main`. The release-branch guard passes only with 2.0.x. Merge with a **merge commit** (not squash), so the rollback can revert it                    | CI green, `deploy` job green                                      |
| 5   | Aleks           | Tag the merge commit: `git tag -a v2.0.0 -m "Release 2.0.0" <merge sha>`, `git push origin v2.0.0`                                                                       | Tag on GitHub                                                     |
| 6   | Aleks           | Open <https://cor3man.github.io/kalendar-vystavok/> (Ctrl+F5), «Войти через Google»                                                                                      | Main screen, «Данные» shows v2.0.0                                |
| 7   | Aleks           | «Данные» → «Импорт» of the secretary's file. The app first downloads `kalendar-data_before-import_…json` (the preview test data); keep it until the release is confirmed | The summary counts match 1.4; the calendar matches 1.4            |
| 8   | Aleks           | Print one A3 (`year`) and one A4 page on the office printer                                                                                                              | Same as from 1.4                                                  |
| 9   | Secretary, Vlad | On their PCs: close and reopen the app (or «Обновить» on the banner), sign in                                                                                            | Their data, their printouts                                       |
| 10  | Aleks           | `npx firebase hosting:channel:delete preview --project vlads-calendar`; remove the preview domain from Authorized domains                                                | Old preview URL is gone                                           |
| 11  | Aleks           | Backup repo: Actions → Firestore backup → Run workflow with **ref empty** (the newest tag)                                                                               | Green; the log says `v2.0.0`; a new commit with the imported data |

## 6. Rollback to 1.4

When 2.0 cannot be used (sign-in, data or printing broken) and a fix is not quick. Data does not
move by itself in either direction: only by export and import.

1. **Save the 2.0 changes**, if anything was entered after the cutover: «Данные» → «Экспорт» in
   2.0 (works offline too). If 2.0 does not open at all: run the backup workflow by hand, or
   locally `FIREBASE_SERVICE_ACCOUNT='<key>' node scripts/backupFirestore.ts out`, and use
   `kalendar-data_*.json`.
2. **Deploy 1.4**: GitHub → Actions → **Rollback** → Run workflow, tag `v1.4.0`. It accepts only
   an existing `vX.Y.Z` tag, builds it and deploys it to Pages in about two minutes.
3. **On each PC**: close the app and reopen it (or Ctrl+F5, or «Обновить» on the banner). 1.4
   shows its start screen: «Продолжить работу» opens the old folder, which 2.0 never touched.
4. **Bring the 2.0 changes back**, if step 1 saved any: in 1.4, «Данные» → «Импорт» of that file
   (1.4 keeps a backup of its folder data first).
5. **Revert the release on `main`**, before anything else is merged into `main` (the next push to
   `main` would deploy 2.0 again):

   ```sh
   git switch main && git pull
   git switch -c revert/release-2.0
   git revert -m 1 <sha of the release merge commit>   # -m 1: keep main's side
   git push -u origin revert/release-2.0               # PR into main, merge after CI
   ```

   This deploys 1.4 again through the normal pipeline, the same app as step 2.

Firestore stays as it was. The rules still allow only the allowlist, and 2.0 can be re-released
on top of it.

### Re-releasing 2.0 after a revert

The release merge is still in `main`'s history, so merging `release/2.0` again would bring only
the commits made after it, not 2.0 itself. Revert the revert first:

1. Fix the problem on `release/2.0` (normal PRs). **Never merge `main` into `release/2.0`** while
   the revert is on `main`: it would remove 2.0 from `release/2.0` too.
2. Bring 2.0 back, then the fixes:

   ```sh
   git switch main && git pull
   git switch -c reapply/2.0          # not release/*: the guard checks only release/X.Y branches
   git revert <sha of the "Revert …" commit>    # 2.0 as first released
   git merge origin/release/2.0                 # the fixes since then; resolve conflicts if any
   npm version 2.0.1 --no-git-tag-version       # plus the CHANGELOG entry [2.0.1]
   npm run check && npm run build && npm run test:e2e
   ```

3. PR `reapply/2.0` → `main`, merge with a merge commit after CI, tag `v2.0.1`.
4. Repeat release-day steps 1 and 6–9: a **new** 1.4 export from the secretary (1.4 was used again
   since the rollback) and its import.

### Rollback test (no-op)

Done once before release day: Rollback with `v1.4.0` while 1.4.0 is live, so users notice
nothing.

| Date                 | Run                                                                                                | Duration                                     | Result                                                                                                                                                                                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-20 22:15 UTC | [50687299693](https://github.com/cor3man/kalendar-vystavok/actions/runs/50687299693), tag `v1.4.0` | 69 s from dispatch (build 37 s, deploy 11 s) | Green; log "Deploying v1.4.0 (00690cd), version 1.4.0". The site then answered 200 with the 1.4 start screen «Папка данных»; footer and «Данные» → «Версия приложения» show **v1.4.0** (checked in Chromium, «Данные» with the in-memory test flag, no real folder) |
| 2026-12-20 22:19 UTC | [50687645699](https://github.com/cor3man/kalendar-vystavok/actions/runs/50687645699), tag `v9.9.9` | a few seconds                                | Refused as intended: failed at "Check the tag" ("Tag v9.9.9 does not exist"); build and deploy skipped                                                                                                                                                              |

The run waited for nothing: `main`'s own deploy of PR #34 had finished first (both share the
`pages` concurrency group, so one would have waited for the other anyway).
