# Mod Update Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Windows desktop app that shows when tracked Minecraft mods and modpacks (Modrinth and CurseForge) last received a release.

**Architecture:** Electron app. Pure-logic modules (sources, tracker, store, i18n, relative time) live in `src/` and take an injectable `fetchFn`, so they are unit-tested with `node:test` and no network. The Electron main process wires them to the renderer through a small IPC surface exposed by a preload script. The renderer is plain HTML/JS/CSS.

**Tech Stack:** Node (built-in `node:test`, global `fetch`), Electron (latest stable), plain JavaScript (CommonJS), `Intl.RelativeTimeFormat`.

**Spec:** `docs/superpowers/specs/2026-12-06-mod-update-tracker-design.md`

## Global Constraints

- All code, comments, docs and default UI text are English; Turkish (`tr`) is a selectable extra UI language, remembered across runs.
- "Last update" = `date_published` (Modrinth) / `fileDate` (CurseForge) of the newest version/file, any channel. Never the project's metadata-edit date.
- Modrinth requests send `User-Agent: ModUpdateTracker/<package version> (desktop app)`.
- CurseForge requests send header `x-api-key`; no key means CurseForge entries report error code `NO_API_KEY`, Modrinth keeps working.
- Error values on entries are stable codes (`NETWORK`, `NOT_FOUND`, `NO_API_KEY`, `INVALID_KEY`, `RATE_LIMITED`, `UNKNOWN`), never display text; the renderer translates them.
- Persisted data: one JSON file `tracker-data.json` in Electron `app.getPath('userData')`.
- No dependencies beyond `electron` (dev) and, if chosen for packaging, `electron-builder` (dev).
- CommonJS modules, 2-space indent, no network in unit tests.

## Review Focus

1. Data file missing or corrupt JSON → app starts with an empty list and settings defaults; corrupt file is renamed to `tracker-data.json.bak`, never crashes. (Task 3)
2. Project with zero published versions/files → `latest: null`, row shows "No releases yet", sorts last. (Tasks 4, 5, 6)
3. CurseForge key missing (no call made) or rejected (HTTP 401/403) → entry error `NO_API_KEY` / `INVALID_KEY`; Modrinth entries unaffected. (Tasks 5, 6)
4. One entry fails (offline, 404, 429) → other entries still refresh; the failed entry keeps its previous `latest` and gets an `error` code. (Task 6)
5. Search text with spaces, `&`, `#`, non-ASCII → URL-encoded correctly; empty query returns `[]` without a request. (Tasks 4, 5)

---

## Type definitions (referenced by every task)

```js
// SearchResult
{ source: 'modrinth' | 'curseforge', projectId: string, name: string,
  kind: 'mod' | 'modpack', summary: string, iconUrl: string | null }

// LatestRelease
{ versionName: string, publishedAt: string /* ISO-8601 */,
  gameVersions: string[], channel: 'release' | 'beta' | 'alpha' }

// TrackedEntry
{ id: string /* `${source}:${projectId}` */, source, projectId, name, kind, iconUrl,
  latest: LatestRelease | null, error: string | null, checkedAt: string | null }

// Data file
{ settings: { language: 'en' | 'tr', curseforgeApiKey: string }, entries: TrackedEntry[],
  lastCheckedAt: string | null }

// fetchFn: (url: string, init?: { headers?: object }) =>
//   Promise<{ ok: boolean, status: number, json(): Promise<any> }>
```

## File Structure

- `package.json` — scripts `start`, `test`; `main: src/main/main.js`
- `src/shared/relativeTime.js` — relative-time text
- `src/shared/i18n.js`, `src/shared/locales/en.js`, `src/shared/locales/tr.js` — translations
- `src/main/store.js` — JSON persistence
- `src/main/sources/modrinth.js`, `src/main/sources/curseforge.js` — site clients
- `src/main/sources/index.js` — dispatch by `source`
- `src/main/tracker.js` — refresh and sort logic
- `src/main/main.js`, `src/main/preload.js` — window and IPC
- `src/renderer/index.html`, `renderer.js`, `styles.css` — UI
- `test/*.test.js` — one file per module
- `README.md`, `.gitignore`

---

### Task 1: Scaffold and relative time

**Files:**
- Create: `package.json`, `.gitignore`, `src/shared/relativeTime.js`, `test/relativeTime.test.js`

**Interfaces:**
- Produces: `relativeTime(isoDate: string, now: Date, locale: 'en'|'tr'): string`

- [ ] **Step 1:** Run `git init`, create `package.json` (name `mod-update-tracker`, `"test": "node --test test/"`, `"start": "electron ."`), `.gitignore` (`node_modules`, `dist`). Install `electron` as a dev dependency.
- [ ] **Step 2: Write failing tests** in `test/relativeTime.test.js` with a fixed `now`:
  - 3 days earlier, `en` → `"3 days ago"`; `tr` → `"3 gün önce"`
  - 40 days earlier, `en` → `"last month"`; 400 days earlier, `en` → `"last year"`
  - 5 minutes earlier, `en` → `"5 minutes ago"`
  - a date in the future clamps to the "now" wording (`"now"` in `en`), no exception
  - invalid date string → returns `""`
- [ ] **Step 3:** Run `npm test`; expect FAIL (module missing).
- [ ] **Step 4:** Implement `relativeTime` with `Intl.RelativeTimeFormat(locale, { numeric: 'auto' })`, picking the largest unit (minute, hour, day, month, year) whose absolute value is ≥ 1.
- [ ] **Step 5:** Run `npm test`; expect PASS. Commit `chore: scaffold project, add relative time`.

### Task 2: Internationalization (English + Turkish)

**Files:**
- Create: `src/shared/i18n.js`, `src/shared/locales/en.js`, `src/shared/locales/tr.js`, `test/i18n.test.js`

**Interfaces:**
- Produces: `t(locale: 'en'|'tr', key: string, params?: object): string` — `{name}`-style placeholders; unknown locale falls back to `en`; unknown key returns the key itself. `locales: { en, tr }` exported for tests.
- Keys needed by the UI (both files define all): `app.title`, `search.placeholder`, `search.button`, `search.noResults`, `kind.mod`, `kind.modpack`, `filter.all`, `column.name`, `column.type`, `column.source`, `column.lastUpdate`, `column.version`, `column.minecraft`, `column.channel`, `channel.release`, `channel.beta`, `channel.alpha`, `row.noReleases`, `row.remove`, `refresh.button`, `refresh.lastChecked`, `refresh.never`, `settings.title`, `settings.language`, `settings.curseforgeKey`, `settings.curseforgeHelp`, `settings.save`, `error.NETWORK`, `error.NOT_FOUND`, `error.NO_API_KEY`, `error.INVALID_KEY`, `error.RATE_LIMITED`, `error.UNKNOWN`, `empty.list`.

- [ ] **Step 1: Write failing tests:** every key of `en` exists in `tr` and vice versa; no value is an empty string; `t('tr','refresh.button')` differs from the `en` value; `t('en','refresh.lastChecked',{time:'x'})` contains `x`; `t('xx','app.title')` equals the `en` value; `t('en','nope')` returns `'nope'`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement the three files. Turkish strings are real translations (e.g. `column.lastUpdate` → "Son güncelleme").
- [ ] **Step 4:** Run; expect PASS. Commit `feat: add English and Turkish translations`.

### Task 3: Persistent store

**Files:**
- Create: `src/main/store.js`, `test/store.test.js`

**Interfaces:**
- Produces: `createStore(filePath: string)` returning `{ load(): Data, save(data: Data): void }`. `defaultData(): Data` exported.

- [ ] **Step 1: Write failing tests** (use `os.tmpdir()` temp dirs):
  - `load()` on a missing file returns `defaultData()` (`language: 'en'`, empty key, `entries: []`, `lastCheckedAt: null`)
  - `save` then `load` round-trips equal data
  - corrupt file content `"{not json"` → `load()` returns defaults AND `<file>.bak` now exists holding the corrupt text
  - `save` writes atomically: write to `<file>.tmp` then rename, so no `.tmp` remains after success
  - missing nested fields in a valid file (e.g. no `settings`) are filled from defaults
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement with `fs` sync calls; merge loaded data over `defaultData()`.
- [ ] **Step 4:** Run; expect PASS. Commit `feat: add JSON store with corruption recovery`.

### Task 4: Modrinth client

**Files:**
- Create: `src/main/sources/modrinth.js`, `test/modrinth.test.js`

**Interfaces:**
- Produces: `search(query: string, kind: 'mod'|'modpack', fetchFn): Promise<SearchResult[]>` and `getLatest(projectId: string, fetchFn): Promise<LatestRelease|null>`. Both throw `Error` whose `.code` is one of the stable error codes.
- Uses endpoints `https://api.modrinth.com/v2/search?query=…&facets=[["project_type:<kind>"]]&limit=10` (hits expose `project_id`, `title`, `description`, `icon_url`) and `https://api.modrinth.com/v2/project/<id>/version`.

- [ ] **Step 1: Write failing tests** with a fake `fetchFn` that records URL and headers:
  - `search('create','mod')` requests a URL containing `facets=` with `project_type%3Amod` (URL-encoded), sends the `User-Agent` header, and maps hits to `SearchResult` with `source: 'modrinth'`
  - query `'a b&c#é'` is encoded (`encodeURIComponent`) in the URL; empty/whitespace query returns `[]` and makes no request
  - `getLatest` with three versions in shuffled order returns the one with the greatest `date_published`, mapping `version_number` → `versionName`, `game_versions`, `version_type` → `channel`
  - `getLatest` with `[]` returns `null`
  - HTTP 404 → rejects with `.code === 'NOT_FOUND'`; 429 → `'RATE_LIMITED'`; fetch rejecting → `'NETWORK'`; other non-ok → `'UNKNOWN'`
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement. Compare dates with `Date.parse`, not string order.
- [ ] **Step 4:** Run; expect PASS. Commit `feat: add Modrinth client`.

### Task 5: CurseForge client

**Files:**
- Create: `src/main/sources/curseforge.js`, `test/curseforge.test.js`

**Interfaces:**
- Produces: `search(query, kind, apiKey: string, fetchFn): Promise<SearchResult[]>` and `getLatest(projectId, apiKey, fetchFn): Promise<LatestRelease|null>`; same error-code convention as Task 4, plus `NO_API_KEY` thrown before any request when `apiKey` is empty, and `INVALID_KEY` for HTTP 401/403.
- Endpoints: `https://api.curseforge.com/v1/mods/search?gameId=<minecraft id>&classId=<mod|modpack class id>&searchFilter=…&pageSize=10` and `https://api.curseforge.com/v1/mods/<id>` (response `data.latestFiles[]` with `displayName`, `fileDate`, `gameVersions`, `releaseType` 1/2/3 → `release`/`beta`/`alpha`). Confirm the Minecraft `gameId` and the two `classId` values in the CurseForge docs and define them as named constants.

- [ ] **Step 1: Write failing tests** (fake `fetchFn`):
  - empty `apiKey` → rejects `NO_API_KEY`, `fetchFn` never called
  - requests carry `x-api-key`; `search` URL contains the constants and the encoded query; hits map to `SearchResult` with `source: 'curseforge'`, `projectId` as string
  - `getLatest` picks the greatest `fileDate` from `latestFiles`; `gameVersions` keeps only strings that look like Minecraft versions (`/^\d+\.\d+(\.\d+)?$/`); `releaseType` mapped to channel
  - `latestFiles: []` → `null`
  - 401 and 403 → `INVALID_KEY`; 404 → `NOT_FOUND`; 429 → `RATE_LIMITED`; fetch rejection → `NETWORK`
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run; expect PASS. Commit `feat: add CurseForge client`.

### Task 6: Source dispatch and tracker logic

**Files:**
- Create: `src/main/sources/index.js`, `src/main/tracker.js`, `test/tracker.test.js`

**Interfaces:**
- Consumes: Task 4 and 5 clients.
- Produces:
  - `sources.search(source, query, kind, settings, fetchFn): Promise<SearchResult[]>`
  - `sources.getLatest(source, projectId, settings, fetchFn): Promise<LatestRelease|null>`
  - `refreshAll(entries: TrackedEntry[], settings, fetchFn, now: Date, concurrency = 4): Promise<TrackedEntry[]>` — returns new entry objects, input not mutated
  - `sortEntries(entries, order = 'latest-desc'): TrackedEntry[]`
  - `entryFromResult(result: SearchResult): TrackedEntry` (`id = source:projectId`, `latest: null`, `error: null`, `checkedAt: null`)

- [ ] **Step 1: Write failing tests** using stub `getLatest` via a fake `fetchFn` or module injection:
  - success sets `latest`, `error: null`, `checkedAt` = `now` ISO
  - one entry rejecting with `.code 'NETWORK'` does not stop others; that entry keeps its previous `latest` and has `error: 'NETWORK'`
  - a non-coded thrown error becomes `error: 'UNKNOWN'`
  - CurseForge entry with empty key gets `NO_API_KEY` while a Modrinth entry in the same call succeeds
  - never more than `concurrency` calls in flight (counter in the stub)
  - `sortEntries` orders by `latest.publishedAt` descending by time value; entries with `latest: null` come last; input array not mutated
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement with a small worker-pool loop; wrap each entry in try/catch.
- [ ] **Step 4:** Run; expect PASS. Commit `feat: add tracker refresh and sort`.

### Task 7: Electron shell and IPC

**Files:**
- Create: `src/main/main.js`, `src/main/preload.js`, `test/ipc-contract.test.js`
- Modify: `package.json` (`main`)

**Interfaces:**
- Consumes: store, sources, tracker.
- Produces `window.api` (via `contextBridge`, `contextIsolation: true`, `nodeIntegration: false`):
  - `getState(): Promise<Data>`
  - `search(query: string, kind: 'mod'|'modpack', source: 'modrinth'|'curseforge'): Promise<{results: SearchResult[]} | {error: string}>`
  - `addEntry(result: SearchResult): Promise<Data>` (ignores duplicates by `id`, then refreshes just that entry)
  - `removeEntry(id: string): Promise<Data>`
  - `refreshAll(): Promise<Data>` (sets `lastCheckedAt`)
  - `saveSettings(settings: {language, curseforgeApiKey}): Promise<Data>`
- IPC channel names are exported as constants from `src/main/ipcChannels.js` so the contract test can compare preload and main.

- [ ] **Step 1: Write failing test** `ipc-contract.test.js`: every channel in `ipcChannels.js` is registered in `main.js` (`ipcMain.handle(CHANNELS.x`) and exposed in `preload.js` (read the files as text and assert each constant name appears in both).
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement. `main.js`: single window 1100×700, load `src/renderer/index.html`, store at `path.join(app.getPath('userData'), 'tracker-data.json')`, use Electron's `net.fetch` or global `fetch` as `fetchFn`, quit on all windows closed. Handlers persist after every mutation.
- [ ] **Step 4:** Run `npm test`; expect PASS. Run `npm start`; expect an empty window to open without console errors. Commit `feat: add Electron shell and IPC`.

### Task 8: Renderer UI

**Files:**
- Create: `src/renderer/index.html`, `src/renderer/renderer.js`, `src/renderer/styles.css`

**Interfaces:**
- Consumes: `window.api` (Task 7), `t` and `relativeTime` (loaded into the renderer; expose them with `<script>` tags or a small bundle-free `require`-less copy under `src/renderer/shared/` generated by the `start` script — builder's choice, but the source of truth stays in `src/shared/`).

- [ ] **Step 1:** Build the layout: header with title, language switch (English / Türkçe), settings button (opens panel with CurseForge key field and help text on getting a free key); toolbar with search box, type selector (Mod/Modpack), source selector (Modrinth/CurseForge), Search button; results dropdown with Add buttons; filter tabs (All / Mod / Modpack); table with columns from Task 2 keys; footer with "Last checked" and a Refresh button. Dark theme.
- [ ] **Step 2:** Behavior: on load call `getState`, render sorted with `sortEntries` logic equivalent (descending `publishedAt`, nulls last); last-update cell shows relative time with the absolute date in a tooltip; `error` codes render translated text in the row without hiding the old data; `latest: null` and no error shows `row.noReleases`; switching language re-renders and calls `saveSettings`; Refresh disables itself while running; empty list shows `empty.list`.
- [ ] **Step 3: Manual check** (record results in the commit message): `npm start`, search "Create" on Modrinth, add it, confirm the row shows a date, version, Minecraft version and channel; add a modpack; switch to Türkçe and confirm all visible text changes; refresh with no CurseForge key and add a CurseForge entry → row shows the `NO_API_KEY` message while the Modrinth row is unaffected; disconnect network, refresh → rows keep data and show the network error.
- [ ] **Step 4:** Commit `feat: add renderer UI`.

### Task 9: Packaging and README

**Files:**
- Create: `README.md`
- Modify: `package.json`

- [ ] **Step 1:** Add `electron-builder` (dev) and a `dist` script producing a Windows portable build; run it and confirm the produced executable launches and shows the window.
- [ ] **Step 2:** `README.md` in English: what the app does, `npm install`, `npm start`, `npm test`, `npm run dist`, how to get a free CurseForge API key and where to paste it, a note that the key is stored in plain text in the user-data JSON file, where the data file lives, and how "last update" is defined.
- [ ] **Step 3:** Run `npm test`; expect all PASS. Commit `docs: add README and packaging`.

---

## Self-review notes

- Spec coverage: search/add (T4–T8), per-entry fields (T4, T5, T8), sort and relative time (T1, T6, T8), refresh and last-checked (T6, T7, T8), type filter (T8), English plus Turkish remembered (T2, T7, T8), API-key handling (T5, T6, T8, T9), User-Agent (T4), portable build (T9). Non-goals have no tasks.
- Type names used identically across tasks: `SearchResult`, `LatestRelease`, `TrackedEntry`, `Data`, `fetchFn`, error codes.
