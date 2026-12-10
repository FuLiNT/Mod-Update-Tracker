'use strict';

// Finds the Workshop items Steam has downloaded on this computer.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** Steam's install folder from the registry, else the usual place, else null. */
function steamRoot(env = process.env) {
  let fromRegistry = null;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true });
    const match = out.match(/SteamPath\s+REG_SZ\s+(.+)/);
    if (match) fromRegistry = path.normalize(match[1].trim());
  } catch (err) {
    // no registry entry
  }
  const fallback = env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'], 'Steam');
  return [fromRegistry, fallback].find((dir) => dir && fs.existsSync(dir)) || null;
}

/**
 * Every library folder Steam knows about, the install folder included.
 * @param {string} root
 * @returns {string[]}
 */
function libraryFolders(root) {
  const folders = [path.normalize(root)];
  try {
    const text = fs.readFileSync(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8');
    for (const match of text.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/g)) folders.push(path.normalize(match[1].replace(/\\\\/g, '\\')));
  } catch (err) {
    // a single library without the index file
  }
  const seen = new Map(folders.map((f) => [f.toLowerCase(), f]));
  return Array.from(seen.values());
}

/**
 * Ids of the downloaded Workshop items of one game.
 * @param {number} appId
 * @param {string[]} libraries
 * @returns {string[]}
 */
function workshopIds(appId, libraries) {
  const ids = new Set();
  for (const library of libraries) {
    try {
      const dir = path.join(library, 'steamapps', 'workshop', 'content', String(appId));
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        if (item.isDirectory() && /^\d+$/.test(item.name)) ids.add(item.name);
      }
    } catch (err) {
      // this library has nothing for the game
    }
  }
  return Array.from(ids);
}

module.exports = { steamRoot, libraryFolders, workshopIds };
