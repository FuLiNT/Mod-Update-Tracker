# Mod Update Tracker

[![Test](../../actions/workflows/test.yml/badge.svg)](../../actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

A Windows desktop app that shows when the mods, modpacks and plugins you follow were last updated, across many games and mod sites. English and Turkish.

[Türkçe README](README.tr.md)

![The list of tracked Minecraft mods](docs/screenshots/list.png)

## What it does

- One table of everything you follow, newest update first, with version, game version, release channel and downloads.
- Marks what changed since the last check, and can check in the background and notify you.
- Release history, changelogs, missing dependencies and notes for each entry.
- Follow creators and see their new and updated projects.
- Several lists per game, list export/import, CSV export and full backup.
- For Minecraft: import a `mods` folder, download and verify updates (with restore), send modpacks to Prism Launcher.
- Themes, layouts, accent colours, switchable effects and a command palette (Ctrl+K).

![Adding a game](docs/screenshots/add-game.png)

## Games and sources

Minecraft, Terraria and Project Zomboid are built in. **+ Add game** adds any Steam game with a Workshop, or a game from one of the mod sites below. Drag the game tabs to reorder them.

| Source | Used for | Needs |
|---|---|---|
| Modrinth | Minecraft | nothing |
| CurseForge | Minecraft and other games | a free API key |
| Hangar, SpigotMC | Minecraft server plugins | nothing |
| Steam Workshop | Steam games | a free key, only for search by name |
| Thunderstore | added games | nothing |
| Factorio mod portal | Factorio | nothing |
| Vintage Story mod database | Vintage Story | nothing |
| Nexus Mods | added games | nothing |
| mod.io | added games | a free API key |
| GitHub releases | any game | nothing (hourly request limit) |

Keys are entered in **Settings**:

- CurseForge: <https://console.curseforge.com>
- Steam Web API: <https://steamcommunity.com/dev/apikey>
- mod.io: <https://mod.io/me/access>

## Run it

Requires Windows and Node.js (any current LTS or newer).

```
npm install
npm start       # run from source
npm test        # run the tests
npm run dist    # build a portable .exe into dist/
```

The build is a single portable file of about 100 MB. It is not code-signed, so Windows SmartScreen may warn on first launch.

## Your data

Lists and settings are stored in `%APPDATA%\mod-update-tracker\tracker-data.json`. API keys are encrypted with Windows' per-user protection; programs running as your user can still decrypt them, so do not share that file. Backups and exported lists never include keys. The app has no account and no telemetry; it only talks to the sites above.

## Known limitations

- Only Modrinth and CurseForge files can be downloaded and installed. Other sources are for tracking.
- CurseForge and mod.io have been tested with mocked responses only, not with real keys.
- Some sources have no official API for everything used here (Thunderstore search, Nexus, the Steam store search) and may change without notice.
- Each entry has one source; the same mod on two sites is not merged.
- Windows only.

## License

[MIT](LICENSE). This project is not affiliated with any of the games or sites it reads from. Game and site names belong to their owners.
