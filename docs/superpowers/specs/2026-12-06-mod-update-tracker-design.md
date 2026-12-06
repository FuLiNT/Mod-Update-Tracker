# Minecraft Mod Update Tracker — Design

Status: approved by the user on 2026-12-06.

## Intent and why
The user makes Minecraft videos. They decide which mod or modpack to cover by checking when it last received an update (for example: "When did Create last update?"). The app shows the last update date of the mods and modpacks they choose, at a glance.

## Goals
- Search mods and modpacks on Modrinth and CurseForge and add them to a tracked list.
- For each entry show: latest release date, version name, Minecraft version(s), and release channel (release/beta/alpha).
- Sort by most recent update first; show relative time ("3 days ago").
- Refresh the whole list with one button; show when the list was last checked.
- Filter by type (mod / modpack).
- All code, comments, docs and default UI text are in English. Turkish is an additional UI language selectable in settings; the choice is remembered.

## Non-goals
- Downloading or installing mods, launcher integration.
- Background checking and notifications.
- Merging the same project across the two sites (each entry has exactly one source in v1).

## Anti-goal
Showing a wrong date. "Last update" is the publish date of the newest released file/version, never the project's metadata-edit date. Editing a project description is not an update.

## Constraints
- Windows desktop app. The user is outcome-oriented, not a developer: it must run with a documented one-command start and be packageable to an installer-free portable build.
- CurseForge needs an API key. The user obtains a free key and pastes it in settings; it is stored locally. Without a key the app works with Modrinth only and says so clearly.
- Modrinth requests must send a descriptive `User-Agent`.
- Field names verified against current docs: Modrinth `GET /v2/project/{id|slug}/version` returns `date_published`, `version_type`, `version_number`, `game_versions`; search uses `facets` with `project_type:mod|modpack`. CurseForge mod objects expose `latestFiles[]` with `fileDate`, `releaseType` (1 release, 2 beta, 3 alpha), `gameVersions`; search takes `gameId` and `classId`; auth is the `x-api-key` header. The builder confirms Minecraft `gameId` and the mod / modpack `classId` values from the CurseForge docs.

## Approaches considered
1. Single-page web tool: no install, but CurseForge cannot be called from a browser.
2. Python command-line tool: simple, visually weak.
3. **Desktop app (chosen by the user):** both sites work, no browser restrictions, heavier to build.

## Decisions
User decided: desktop app; English content with Turkish as an extra language.
My calls (approved with the design):
- Electron with plain JavaScript (Node only; Tauri would need a Rust toolchain). API calls run in the main process, so there is no CORS problem.
- Tracked list and settings live in one JSON file in the Electron user-data folder. The API key is stored in that file in plain text; the README says so.
- The newest file counts regardless of channel (beta/alpha included); the channel is shown as a badge.
- UI: search/add bar on top, sortable table below (name, type, source, last update, version, Minecraft version, channel), dark theme.

## Left to the builder
Folder structure details, table component, error-message wording, rate-limit handling details, packaging tool.
