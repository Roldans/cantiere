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