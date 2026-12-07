'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeError, codeForStatus } = require('./sources/errors');

// The only places the two sites serve files from.
const DOWNLOAD_HOSTS = new Set(['cdn.modrinth.com', 'edge.forgecdn.net', 'mediafilez.forgecdn.net']);

// A bare .jar name: nothing that could point outside the mods folder.
function isJarName(name) {
  return typeof name === 'string' && /^[^\\/:*?"<>|]+\.jar$/i.test(name);
}

function isAllowedDownload(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && DOWNLOAD_HOSTS.has(u.hostname);
  } catch (err) {
    return false;
  }
}

const exists = (file) => fs.access(file).then(() => true, () => false);

// Loaders only read *.jar, so "name.jar.old" stays in the folder without being loaded.
async function backupPath(file) {
  let candidate = `${file}.old`;
  for (let n = 2; await exists(candidate); n += 1) candidate = `${file}.old${n}`;
  return candidate;
}

// A running game keeps its jars open.
function fileError(err) {
  return err && ['EBUSY', 'EPERM', 'EACCES'].includes(err.code) ? makeError('FILE_LOCKED', err.message) : err;
}

/**
 * Replace one mod file with a newer one. The old file is renamed, never deleted, and
 * nothing changes unless the download matches its published SHA-1.
 * @param {{dir: string, oldFile: string, download: {url: string, fileName: string, sha1: string}, fetchFn: Function}} job
 * @returns {Promise<{file: string, backup: string}>}
 */
async function installUpdate({ dir, oldFile, download, fetchFn }) {
  const { url, fileName, sha1 } = download || {};
  if (!sha1 || !isJarName(fileName) || !isAllowedDownload(url)) throw makeError('NO_DOWNLOAD');
  if (!isJarName(oldFile) || !(await exists(path.join(dir, oldFile)))) throw makeError('FILE_MISSING');
  const target = path.join(dir, fileName);
  const replacesItself = fileName.toLowerCase() === oldFile.toLowerCase();
  if (!replacesItself && (await exists(target))) throw makeError('FILE_EXISTS');

  let data;
  try {
    const res = await fetchFn(url);
    if (!res.ok) throw makeError(codeForStatus(res.status), `HTTP ${res.status}`);
    data = Buffer.from(await res.arrayBuffer());
  } catch (err) {
    throw err && err.code && typeof err.code === 'string' ? err : makeError('NETWORK', err && err.message);
  }
  if (crypto.createHash('sha1').update(data).digest('hex') !== sha1.toLowerCase()) throw makeError('BAD_HASH');

  const part = `${target}.part`;
  const old = path.join(dir, oldFile);
  const backup = await backupPath(old);
  try {
    await fs.writeFile(part, data);
    await fs.rename(old, backup);
    try {
      await fs.rename(part, target);
    } catch (err) {
      await fs.rename(backup, old);
      throw err;
    }
  } catch (err) {
    await fs.rm(part, { force: true });
    throw fileError(err);
  }
  return { file: fileName, backup: path.basename(backup) };
}

module.exports = { installUpdate };
