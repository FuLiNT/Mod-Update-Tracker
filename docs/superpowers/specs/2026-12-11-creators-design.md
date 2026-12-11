# Following creators

## Intent
Follow the people who publish mods, modpacks and collections, in all three games, and be told
when they publish something new or update something they already have.

## Approaches
- Add a creator's projects to the active list automatically. Smallest change, but prolific
  creators crowd the owner's lists.
- **Chosen by the owner: a separate Creators section.** Lists stay as they are.

## Behaviour
- Each game tab gets a switch: **My lists | Creators**. Creators belong to a game, not to a list.
- Follow from a tracked row's details (and from a search result): "Follow creator". A project with
  several creators offers one button per creator.
- The Creators view shows each followed creator with their projects, most recently updated first:
  name, type, last update, a **New** or **Updated** badge, open page, and add to the current list.
  A creator can be unfollowed.
- Refresh and the background check also cover creators. Notifications name what is new or updated.
- Following a creator marks nothing as new; only later changes do.
- "Mark all as seen" clears creator badges too.
- At most the 50 most recently updated projects per creator.

## Finding a creator by name
The Creators view has its own search box, as far as each source allows:
Modrinth takes the exact username; CurseForge matches part of an author name among the mods the
search returns; Steam takes a profile link or the custom profile address.

## Sources
| Source | Creator is | Needs |
|--------|-----------|-------|
| Modrinth | a project member (user) | nothing |
| CurseForge | a mod author | the CurseForge key |
| Steam | the item's creator account | the Steam Web API key (mods and collections) |

Without the needed key the Follow button explains that, and nothing else changes.

## Not included
- A general people search: no source offers one for display names.
- Modrinth organisations and Modrinth user collections.
- Installing or downloading from the Creators view.

## To check while building
- Steam's creator listing with an ordinary key has not been tried live; the owner's key is needed.
- Which date from Modrinth and CurseForge moves only on a new release, not on a description edit.
