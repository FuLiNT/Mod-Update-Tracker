# Add game

Date: 2026-12-12. Approved in chat ("Evet, oyun ekle").

## Intent
Track mods for any game, not only Minecraft, Terraria and Project Zomboid.

## Approaches
1. "Add game" button: search a game by name, add it, it gets its own tab. Chosen.
2. Paste a Workshop link and let the tab appear. Smaller, but no search and no CurseForge games.
3. A browsable catalogue as the first screen. More work, little gain.

## Design
- A game is `{id, home, name, sources, steamAppId | curseforgeId}`. The three built-ins stay;
  added ones are saved in `data.games` (`steam-<appid>` or `cf-<gameid>`, one source each, at most 30).
- Finding games: Steam store search (`store.steampowered.com/api/storesearch`, undocumented), kept
  only when `appdetails` lists Steam Workshop (category 30); a pasted Workshop or store link also
  works. CurseForge `/v1/games` when a CurseForge key is set. Modrinth is Minecraft only.
- Adding switches to the new tab. Removing (added games only, after a confirm) removes its lists,
  the entries that were only in them and its followed creators.
- Minecraft-only features (loaders, Minecraft versions, mods-folder import, install, Prism) stay
  hidden elsewhere. CurseForge games other than Minecraft have mods only, no modpacks.
- Backups carry added games, rebuilt from a whitelist.

## Non-goals
Merging one game from two sources; installing mods for added games.
