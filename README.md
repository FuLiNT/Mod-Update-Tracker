# Mod Update Tracker

A small Windows desktop app (Electron) that shows when your tracked Minecraft mods and modpacks were last updated. Search Modrinth and CurseForge, add the projects you care about, and see the latest release date, version, Minecraft version and release channel in one table sorted by most recent update (the columns are not clickable). One button refreshes the whole list.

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
- `npm run dist` runs `electron-builder --win portable`. It produces a single installer-free executable at `dist/Mod Update Tracker <version>.exe` (and an unpacked copy in `dist/win-unpacked/`). The build is unsigned, so Windows SmartScreen may warn on first launch. The first build downloads Electron and electron-builder tooling, so it needs internet access.

## CurseForge API key

CurseForge requires an API key. It is free.

1. Open the developer console at https://console.curseforge.com and sign in.
2. Create or copy an API key.
3. In the app, open Settings and paste the key into the CurseForge API key field, then save.

**Security note: the key is stored in PLAIN TEXT.** It is saved in `tracker-data.json` in the Electron user-data folder. Anyone who can read your user profile can read the key. Do not share that file.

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

The UI is English by default. Turkish can be selected with the language switch in the app header, next to the title. The choice is remembered.

## Known limitations

Requests time out after 15 seconds and show a network error.

- CurseForge search and refresh both require an API key. Without a key, searching CurseForge returns a "no API key" error. Existing CurseForge entries show a "key missing" error badge on refresh and keep their last known data. Modrinth entries are unaffected.
- The CurseForge IDs used (game 432, mod class 6, modpack class 4471) come from third-party SDKs and could not be verified live without a key. To verify them, call `GET https://api.curseforge.com/v1/categories?gameId=432&classesOnly=true` with your key in the `x-api-key` header and check the class IDs.
- Each entry has exactly one source (Modrinth or CurseForge). The same project on both sites is not merged.
- There are no background checks and no notifications. Refresh manually.
- The portable build is unsigned and uses the default Electron icon.
