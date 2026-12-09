'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const EXE = 'prismlauncher.exe';

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch (err) {
    return false;
  }
}

/**
 * Whether a path is an existing Prism Launcher executable. Only such a file is ever started.
 * @param {any} file
 * @returns {boolean}
 */
function isPrismExe(file) {
  return typeof file === 'string' && path.isAbsolute(file) && path.basename(file).toLowerCase() === EXE && isFile(file);
}

// Where the Windows installer and the usual per-machine installs put it.
function candidates(env) {
  const roots = [
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'),
    env.ProgramFiles,
    env['ProgramFiles(x86)'],
  ];
  return roots.filter(Boolean).map((root) => path.join(root, 'PrismLauncher', EXE));
}

/**
 * The saved executable if it still exists, else a standard install location, else null.
 * @param {string} saved
 * @param {object} [env]
 * @returns {string|null}
 */
function findPrism(saved, env = process.env) {
  return [saved, ...candidates(env)].find(isPrismExe) || null;
}

/**
 * Ask Prism Launcher to import a pack from a URL. It downloads the file itself and shows
 * its own import dialog. No shell is involved, so the URL is only ever one argument.
 * @param {string} exe
 * @param {string} url
 */
function launchPrism(exe, url) {
  spawn(exe, ['--import', url], { detached: true, stdio: 'ignore' }).unref();
}

module.exports = {
  find: findPrism, accept: isPrismExe, launch: launchPrism, findPrism, isPrismExe, launchPrism,
};
