# Terraria and Project Zomboid tabs

## Intent
The same tracker, for Steam Workshop mods of tModLoader and Project Zomboid, as tabs inside
Mod Update Tracker. Minecraft behaviour does not change.

## Approaches
- Separate app per game, or one new project building two exes: rejected by the owner.
- **Chosen: tabs in this app.** Each list belongs to a game, so the existing list features
  (refresh, new marker, notes, sorting, stale removal, CSV, sharing, background checks) work
  unchanged. Switching tab means switching to that game's list.

## Behaviour
- Add by pasting a Workshop link or id (no key), by importing downloaded Workshop mods (no key),
  or by name search (needs a free Steam Web API key).
- Collections take the place of modpacks. Their date is the newest update among the collection and
  its mods. Their details list the mods with dates and allow following all of them.
- No download or install: Steam updates the files. No release channels, no changelogs.
