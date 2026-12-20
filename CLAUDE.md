# CLAUDE.md - Cantiere

Cantiere is a PWA for Margherita to manage art-restoration projects ("cantieri") as Gantt charts.
Some tasks are linked to a Google Drive folder: the more files (and the larger they are) in that folder,
the bigger the task's bar.

This repo lives nested inside a Kingdom Code checkout (`kingdom-code/cantiere`). It is its own git repo
(`Roldans/cantiere`, public). Run every git and gh command from this folder (`git -C cantiere ...` from the
parent). Never commit to, or modify, the parent `kingdom-code` repo.

## Stack

- React + TypeScript + Vite, installable PWA (desktop, Android, iOS via Safari "Add to Home Screen").
- Gantt drawn in SVG by us (or a light library such as Frappe Gantt if it fits).
- Google Identity Services (browser token flow) + Drive API v3. No backend, no own user/password.
  - Scope `drive.metadata.readonly`: count files and sum sizes of a linked folder (recursive).
  - Scope `drive.appdata`: projects saved as JSON in the user's hidden appDataFolder.
  - Cached copy in browser storage for fast load; Drive is the source of truth.
- Hosting: GitHub Pages (public repo).

## Sign-in

- Without a session the app shows only the sign-in screen (language selector included) and does not render the app.
  This is a screen gate, not access control: projects live in this browser's storage and anyone with the device can
  read them. `resolveLang` reads the stored projects once at startup, only to pick the language. Each Google
  account has its own copy on the device. Code lives in `src/auth/` (pure, injected deps) plus `Gate`,
  `SignInScreen`, `AccountMenu` and `SessionBanner` in `src/components/`.
- While a sign-in attempt is open, `signIn` does nothing and the screen offers Cancel (a popup may never call back).
  "Use another account" keeps the current session until the new account arrives; cancel or failure leaves it untouched.
  The account lookup times out after 15 s. The account menu is hidden while a sheet is open, so a draft is never lost to it.
- The access token lives in memory only: never in storage, logs or URLs. Only a hint `{permissionId, email}` is
  persisted (`cantiere.auth.hint.v1`). After a reload the user taps sign-in again.
- Every token request runs synchronously inside a click. No silent renewal and no request at load or at expiry:
  an expired session keeps the app mounted and shows a banner with a "Sign in again" button.
- Scopes are `drive.appdata` and `drive.metadata.readonly`, with `include_granted_scopes: false`. `drive.readonly` is added only
  when the user presses "Allow reading files" to count PDF pages; the hint then remembers it (`files`), because a token only
  carries the scopes that were asked for. Never add another.
- No `VITE_GOOGLE_CLIENT_ID` means local-only mode: the app runs as before with a notice and never loads the Google script.
  The client ID comes from the repo variable `VITE_GOOGLE_CLIENT_ID` at deploy; locally from `.env.local` (see `.env.example`).
  `deploy.yml` fails early when that variable is empty, so production cannot publish in local-only mode; `ci.yml` does not need it.
- The dev server is pinned to port 5173 (`strictPort`) because OAuth only accepts the registered origin.
- New UI strings go in per-area files (`src/i18n/messages/en.<area>.ts` and `it.<area>.ts`) spread into `en.ts` and `it.ts`.

## Rules

- No secrets in the repo. The OAuth client ID is public by design and goes in `.env` / Vite env as
  `VITE_GOOGLE_CLIENT_ID`; nothing else.
- Never put Margherita's project data or Drive contents in the repo, tests or fixtures; use invented data.
- UI language: English by default, Italian selectable (the user is Italian). Code, comments and commits in English.
  - Every user-visible text lives in `src/i18n/messages/*`. Add a new string to `en.ts` first, then to every other
    language (`tsc` and the parity test fail otherwise). Components call `t('key', {params})` from `useI18n()`; plurals are
    plural messages with a `count`.
  - Numbers, dates and plurals go through `src/i18n` (never `toLocale*`, `Intl.*` or inline text elsewhere).
    `duration.ts`, `shift.ts`, `model.ts` and `storage.ts` stay pure: no React, no i18n.
  - A user's own data (project, task and folder names, notes) is never translated. The first-visit rule: English,
    unless this device already holds saved projects (then Italian); the choice is stored under `cantiere.lang.v1`.
- Mobile first-class for viewing and quick edits; heavy planning happens on desktop.

## Drive code (`src/drive`)

- All or nothing: a scan or rescan either completes and is applied, or fails and changes no data. A stopped run
  (cancel, expired session, rate limit, network) applies nothing; only a problem of one folder (gone, too big, incomplete or unreadable list) is isolated to its tasks.
- The access token is read just before each request and goes only into the `Authorization` header, only to the
  Google APIs host. Never in a URL, a log, an error message, storage or a test fixture. Resource keys from pasted
  links live in memory for the page only.
- Keep decisions out of components: what a pick, unlink, scan result or "rescan all" does is a pure function in
  `src/drive` (`linkDraft.ts`, `rescan.ts`) with unit tests; components only start and abort the real work.
- Tests never depend on real time or on the machine time zone: inject the clock, timers and fetch, and wait for
  a condition (`until`, `settle` in `fakeDrive.ts`), not for milliseconds.
- UI text lives in `src/i18n/messages/en.<area>.ts` and `it.<area>.ts` (spread into `en.ts` / `it.ts`), never inline.
  A progress counter may update the screen often, but polite announcements are throttled (`announce.ts`).

## PDF pages (`pdfPages.ts`, `pdfjs.ts`)

- Only with the `pages` measure does a scan open files, and only PDFs: pdf.js reads the parts of each file it needs
  through our client. Nothing of the content is kept, only the count. Counts are cached per file and md5 in `cantiere.pages.v1.<account>`.
- `pdfjs.ts` is the only file that imports pdf.js, loaded on first use. Use the legacy build: older phones need it.
- A PDF that cannot be opened, and files that are not PDFs, are shown to the user and never silently counted as zero.
  Any other failure stops the scan and applies nothing.

## Reading plan (`src/reading.ts`)

- A scan with the `pages` measure also keeps each PDF's id, name, md5 and pages in `driveStats.pdf.docs` (`pages: null` when it
  could not be opened). Older scans have no `docs`: the app asks for one rescan.
- One person reads for all projects, so the daily pages are shared by all tasks, never per task. The task that ends first goes first;
  a task's own rate sets how much of the day its pages use. What was read today (`readToday`) is taken from today's share only.
- Plans are always computed, never stored. Only `read` (pages per document id) and `readToday` are saved. Once `read` exists, progress follows it.
- The plan never moves dates by itself: when the reading ends late the app says so and offers a button, which sets fixed dates.
- A rescan keeps `read` and reports new, changed and removed documents; choosing another folder starts from zero.
- "Today" is the device's local day and is passed in as a value; `reading.ts` has no clock.

## Projects in Drive (`src/sync`)

- Projects live in `cantiere-projects.json` in the user's appDataFolder, with one previous version in `.bak`. The app
  needs a connection: until Drive answers, the device's copy (`cantiere.cache.v1.<account>`) is shown but cannot be edited.
- Last edit wins, for the whole file. The `.bak` is written before the first save of a session and before replacing a
  version this device has not seen; if that fails, nothing is overwritten. Coming back to the page looks for a newer version.
- An edit is in the device's copy at once, marked unsent until Drive confirms it, and sent on the next visit if needed.
- A file that is unreadable or from a newer app version is never overwritten. Raise `VERSION` in `document.ts` when an
  older app could damage the new format.
- Saves use `tokenFor(account)`, never `getAccessToken`, so one account's projects cannot reach another account's Drive.
- `cantiere.projects.v1` is the store of local-only mode and the source of the one-time import. Never delete it.

## Commands

```bash
npm install        # once
npm run dev        # local dev server
npm test           # vitest
npm run build      # type-check + production build (base /cantiere/)
```

CI and deploy: pull requests run `.github/workflows/ci.yml` (tests and build); merging to `main` runs
`.github/workflows/deploy.yml`, which tests, builds and publishes to GitHub Pages
(https://roldans.github.io/cantiere/).