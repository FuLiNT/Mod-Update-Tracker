'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { fingerprint } = require('./fingerprint');

const MAX_FILES = 2000;

/**
 * SHA-1 (Modrinth) and fingerprint (CurseForge) of every .jar directly inside a folder (disabled mods ending in .jar.disabled
 * are skipped). Unreadable files are left out.
 * @param {string} dir
 * @returns {Promise<{file: string, sha1: string, fingerprint: number}[]>}
 */
async function hashJars(dir) {
  const names = (await fs.readdir(dir, { withFileTypes: true }))
    .filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.jar'))
    .map((d) => d.name)
    .slice(0, MAX_FILES);
  const out = [];
  for (const file of names) {
    try {
      const data = await fs.readFile(path.join(dir, file));
      out.push({ file, sha1: crypto.createHash('sha1').update(data).digest('hex'), fingerprint: fingerprint(data) });
    } catch (err) {
      // locked or unreadable file: skip it
    }
  }
  return out;
}

module.exports = { hashJars };
