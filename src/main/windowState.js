'use strict';

const fs = require('node:fs');

const MIN_WIDTH = 700;
const MIN_HEIGHT = 500;
const MAX_SIZE = 10000;
const VISIBLE = 100; // pixels of the window that must lie on a screen

const isInt = (v) => Number.isInteger(v) && Math.abs(v) < 100000;

/**
 * The window size and place saved last time. Position is dropped when no screen shows it
 * any more (a monitor was unplugged); anything unusable gives null.
 * @param {string} file
 * @param {{x: number, y: number, width: number, height: number}[]} areas work areas of the screens
 */
function loadWindowState(file, areas) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const { width, height } = raw;
  if (!isInt(width) || !isInt(height) || width < MIN_WIDTH || height < MIN_HEIGHT || width > MAX_SIZE || height > MAX_SIZE) return null;
  const state = { width, height, maximized: raw.maximized === true };
  if (isInt(raw.x) && isInt(raw.y)) {
    const shown = areas.some((a) => raw.x + VISIBLE <= a.x + a.width && raw.x + width - VISIBLE >= a.x
      && raw.y + VISIBLE <= a.y + a.height && raw.y >= a.y - 20);
    if (shown) Object.assign(state, { x: raw.x, y: raw.y });
  }
  return state;
}

function saveWindowState(file, state) {
  try {
    fs.writeFileSync(file, JSON.stringify(state));
  } catch (err) {
    // A window that forgets its size is not worth a failure.
  }
}

module.exports = { loadWindowState, saveWindowState };
