'use strict';

// Wrapped so its constants stay out of the page's shared script scope.
(function () {
const RELEASE_VERSION = /^\d+\.\d+(\.\d+)?$/;
const DAY_MS = 86400000;

/**
 * Compare dotted Minecraft versions numerically ("1.9" < "1.21").
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Releases to search: the stored history (newest first), or just the latest one for
 * entries saved before history existed.
 * @param {{latest: any, history?: any[]}} entry
 * @returns {any[]}
 */
function releasesOf(entry) {
  if (Array.isArray(entry.history) && entry.history.length > 0) return entry.history;
  return entry.latest ? [entry.latest] : [];
}

/**
 * Newest release of an entry that supports a Minecraft version, or null.
 * @param {{latest: any, history?: any[]}} entry
 * @param {string} version
 * @returns {any|null}
 */
function releaseForVersion(entry, version) {
  const hit = releasesOf(entry).find((r) => Array.isArray(r.gameVersions) && r.gameVersions.includes(version));
  return hit || null;
}

/**
 * All release-style Minecraft versions seen across the tracked entries, newest first.
 * @param {{latest: any, history?: any[]}[]} entries
 * @returns {string[]}
 */
function collectVersions(entries) {
  const seen = new Set();
  for (const entry of entries) {
    for (const r of releasesOf(entry)) {
      for (const v of Array.isArray(r.gameVersions) ? r.gameVersions : []) {
        if (typeof v === 'string' && RELEASE_VERSION.test(v)) seen.add(v);
      }
    }
  }
  return Array.from(seen).sort((a, b) => compareVersions(b, a));
}

/**
 * Mean number of days between consecutive releases, over the newest `count` releases.
 * Returns null when fewer than two releases have a valid date.
 * @param {{publishedAt: string}[]} history
 * @param {number} [count]
 * @returns {number|null}
 */
function averageGapDays(history, count = 10) {
  const times = (Array.isArray(history) ? history : [])
    .map((r) => Date.parse(r && r.publishedAt))
    .filter((t) => !Number.isNaN(t))
    .sort((a, b) => b - a)
    .slice(0, count);
  if (times.length < 2) return null;
  return (times[0] - times[times.length - 1]) / (times.length - 1) / DAY_MS;
}

const insights = { compareVersions, releaseForVersion, collectVersions, averageGapDays };

if (typeof module !== 'undefined' && module.exports) {
  module.exports = insights;
} else {
  globalThis.ModTrackerInsights = insights;
}
})();
