# Mod Update Tracker

A small Windows desktop app (Electron) that shows when your tracked Minecraft mods and modpacks were last updated. Search Modrinth and CurseForge, add the projects you care about, and see the latest release date, version, Minecraft version and release channel in one table sorted by most recent update. One button refreshes the whole list.

## Appearance

Settings has an Appearance part: layout (table, side menu, cards), spacing, text size, corners, accent colour, and switches
the effects. Each game has its own colour.

Star a mod to pin it to the top of its list.

The Activity tab shows the releases of the open list day by day and how many came out each week.

Ctrl+K opens a command palette to jump to a mod, list, game or action; `/` focuses the search.

Themes: follow Windows, dark, light, black, midnight and sepia. The window remembers its size and place.

## Adding games

Minecraft, Terraria and Project Zomboid are built in. "Add game" finds any Steam game that has a
Workshop (by name, store link or Workshop link), any game on Thunderstore (no key needed) and, with a
CurseForge key, CurseForge's games. Each
added game gets its own tab, lists and creators. Installing mods stays a Minecraft feature.

## Mod sources

| Source | Where | Needs |
|---|---|---|
| Modrinth, CurseForge | Minecraft (CurseForge also other games) | CurseForge: a key |
| Hangar, SpigotMC | Minecraft server plugins | nothing |
| Steam Workshop | Steam games | a key only for name search |
| Thunderstore, Factorio, Vintage Story, Nexus Mods | added games | nothing |
| mod.io | added games | a free key from mod.io/me/access |
| GitHub releases | every game | nothing, but GitHub limits requests per hour |

Paste a repository address to follow a GitHub mod. Only Modrinth and CurseForge files can be installed.

## Following creators

The **Creators** view of each game tab lists the people you follow and their projects, marked
**New** or **Updated** after a refresh. Follow from "Follow creator" on a mod, or find them by name:

- Modrinth: the exact username.
- CurseForge: part of the author name (needs the CurseForge key).
- Steam: a profile link or custom profile address (needs the Steam Web API key).

## Terraria and Project Zomboid

The tabs under the title switch game. Each game has its own lists.

- Add a mod or a Steam collection by pasting its Workshop link into the search box.
- **Import downloaded mods** adds the Workshop mods Steam has already downloaded.
- Searching by name needs a free Steam Web API key, entered in Settings.
- A collection is dated by its most recently updated mod; open it to see them all.
- Steam installs updates itself, so there is no download or install button here.

## Features

- **Sorted list** of tracked mods and modpacks with relative times ("3 days ago"; hover for the exact date).
- **Minecraft version filter:** pick a version to see only entries that have a release for it. The row then shows the newest release built for that version, so you can see when each mod last updated for, say, 1.21.1.
- **Release history:** open the arrow next to a name to see the latest releases, the average gap between them, and download and follower (or like) counts. Modrinth history covers up to 50 versions. CurseForge only lists a project's most recent files.
- **New-update marker:** after a refresh, entries with a newer release than before get a "New" badge. Opening an entry's details, or "Mark all as seen", clears it.
- **Notes:** keep a short note on any entry.
- **Open project page** (the arrow button on each row; only modrinth.com and curseforge.com links open) and **Export CSV** for the whole list.
- **Settings:** language (English or Turkish), dark or light theme, and refresh-on-start (on by default).
- **Search:** sort by best match, downloads, popularity or last update (leave the box empty to browse the top projects). In Settings choose endless scrolling or pages of 50; pages add a "Follow all" button.
- **List upkeep:** order the list by last update, name or downloads, and remove entries with no update for over a year with one button.
- **Import a mods folder:** pick your `mods` folder and the files Modrinth recognises (and, with an API key, CurseForge) are added, with an "Update available" mark when a newer build exists for the same Minecraft version and loader. A less stable channel than the installed one is never suggested.
- **Install updates:** open such an entry and press "Download and install". The download is checked against its published SHA-1, and the old file stays in the folder as `name.jar.old`. Delete it, or rename it back to undo. "Update all" does this for every mod with an update, and "Restore previous" puts the old file back (one step).
- **Prism Launcher:** on a modpack, "Add ... to Prism Launcher" sends the newest pack file to Prism (`prismlauncher.exe --import <link>`), which downloads it and creates the instance after you confirm. Prism is found in its usual install folders; otherwise you are asked to select `prismlauncher.exe` once. CurseForge packs only work when the author allows third-party downloads.
- **Version upgrade check:** choose a Minecraft version (and optionally a loader) to see how many entries are ready and which are still waiting.
- **Changelogs, dependencies, modpack contents:** open an entry's details. Missing required dependencies are flagged and can be added from there. Modpack contents are available for Modrinth packs only.
- **Several lists:** keep one list per server or profile. Export a list to a file and import it elsewhere (the API key is never included). Each list remembers its own `mods` folder, so use one list per instance: import that instance's folder while its list is open.
- **Compact, sortable table** with type and source under the name, shortened version names (hover for the full one) and a footer count of tracked, shown and per-channel entries.
- **Background checks (off by default):** the app stays in the tray when closed, checks every 1 to 24 hours and shows a Windows notification for new updates.
- **Start with Windows (off by default):** with background checks on, it starts hidden in the tray.

## Requirements

- Node.js and npm. Tested with Node v26; any current LTS or newer should also work.
- Windows (the portable build targets Windows x64).
- Optional: a free CurseForge API key (see below). Without it the app works with Modrinth only.

## Commands

```
npm install     # install dependencies (Electron, electron-builder)
npm start       # run the app from source
npm test        # run the automated tests (node --test)
npm run dist    # build a Windows portable executable
```

- `npm start` opens the app window.
- `npm test` runs all tests in `test/` with Node's built-in test runner.
- `npm run dist` runs `electron-builder --win portable`. It produces a single installer-free executable at `dist/Mod Update Tracker <version>.exe` (and an unpacked copy in `dist/win-unpacked/`). The build is unsigned, so Windows SmartScreen may warn on first launch. The file is about 100 MB because it bundles Electron (Chromium and Node); the build already drops unused Electron language packs and uses maximum compression. The first build downloads Electron and electron-builder tooling, so it needs internet access.

## CurseForge API key

CurseForge requires an API key. It is free.

1. Open the developer console at https://console.curseforge.com and sign in.
2. Create or copy an API key.
3. In the app, open Settings and paste the key into the CurseForge API key field, then save.

**Security note:** the key is saved in `tracker-data.json`, encrypted with Windows' per-user protection (Electron `safeStorage`). Programs running as your Windows user can still decrypt it. If encryption is unavailable it is stored in plain text. Do not share that file.

## Where your data lives

The tracked list, settings, language choice and API key are kept in one file:

```
<Electron userData folder>\tracker-data.json
```

The code uses `app.getPath('userData')`. Electron names that folder after the `name` in `package.json` (`mod-update-tracker`), because no separate `productName` is set at the top level. On Windows this is normally:

```
%APPDATA%\mod-update-tracker\tracker-data.json
```

This location is derived from the code (Electron's `app.getPath('userData')`, the `name` in `package.json`, and no `app.setName` call), so the portable build and `npm start` should use the same folder. To confirm, open `%APPDATA%` in Explorer and look for the folder. The file itself appears only after the first change, such as adding an entry or saving settings. To reset the app, close it and delete that file.

## How "last update" is defined

"Last update" is the publish date of the newest released file or version of the project, in any channel (release, beta or alpha). The channel is shown as a badge. Editing a project's description or other metadata does not count as an update.

## Language

The UI is English by default. Turkish can be selected with the language switch in the app header, next to the title. The choice is remembered, as are the theme and refresh-on-start settings.

## Known limitations

Requests time out after 15 seconds and show a network error.

- CurseForge search and refresh both require an API key. Without a key, searching CurseForge returns a "no API key" error. Existing CurseForge entries show a "key missing" error badge on refresh and keep their last known data. Modrinth entries are unaffected.
- The CurseForge IDs used (game 432, mod class 6, modpack class 4471) come from third-party SDKs and could not be verified live without a key. To verify them, call `GET https://api.curseforge.com/v1/categories?gameId=432&classesOnly=true` with your key in the `x-api-key` header and check the class IDs.
- Each entry has exactly one source (Modrinth or CurseForge). The same project on both sites is not merged.
- Background checks run only while the app is running (in the tray). "Start with Windows" points at the current `.exe`; if you move it, open it once so the entry is updated.
- CurseForge file matching and downloads have not been verified with a real API key. Some authors block third-party downloads; use the project page for those.
- The portable build is unsigned.
- Version filtering and history only know the releases the site reports: Modrinth up to 50 versions, CurseForge its latest files. An older build for a version may be missing on CurseForge.
- The exported CSV is UTF-8 with a byte-order mark so Excel reads Turkish characters. The Minecraft version column joins versions with spaces.
- Data saved by v0.1 is upgraded automatically on first load; run a refresh to fill in history and stats.
