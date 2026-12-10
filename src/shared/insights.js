'use strict';

// Wrapped so its constants stay out of the page's shared script scope.
(function () {
const RELEASE_VERSION = /^\d+\.\d+(\.\d+)?$/;
const DAY_MS = 86400000;
const CHANNEL_RANK = { release: 0, beta: 1, alpha: 2 };
const SHORT_LIMIT = 36;
const STALE_DAYS = 365;

/**
 * Compare dotted Minecraft versions numerically ("1.9" < "1.21").
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareVersions(a, b) {
  // Only the numbers count, so Project Zomboid's "Build 42" sorts too.
  const pa = (a.match(/\d+/g) || []).map(Number);
  const pb = (b.match(/\d+/g) || []).map(Number);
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
function releaseForVersion(entry, version, loader) {
  const hit = releasesOf(entry).find((r) => matches(r, version, loader));
  return hit || null;
}

// An empty version or loader matches anything. Releases that list no loader match any loader.
function matches(release, version, loader) {
  const versions = Array.isArray(release.gameVersions) ? release.gameVersions : [];
  const loaders = Array.isArray(release.loaders) ? release.loaders : [];
  return (!version || versions.includes(version)) && (!loader || loaders.length === 0 || loaders.includes(loader));
}

/**
 * Whether any release of the entry (not only the stored history) supports the target.
 * @param {{latest: any, history?: any[], compat?: string[]}} entry
 * @param {string} version
 * @param {string} [loader]
 * @returns {boolean}
 */
function supports(entry, version, loader) {
  if (Array.isArray(entry.compat) && entry.compat.length > 0) {
    return entry.compat.some((pair) => {
      const [v, l] = pair.split('|');
      return v === version && (!loader || l === '*' || l === loader);
    });
  }
  return releaseForVersion(entry, version, loader) !== null;
}

/**
 * A version name short enough for a table cell: CurseForge names are often whole file names.
 * @param {string} name
 * @returns {string}
 */
function shortVersion(name) {
  const clean = String(name || '').replace(/\.(jar|zip|mrpack)$/i, '').replace(/[-_ ]?projectid-\d+/i, '');
  if (clean.length <= SHORT_LIMIT) return clean;
  return `${clean.slice(0, 22)}…${clean.slice(-(SHORT_LIMIT - 23))}`;
}

/**
 * For an installed mod: the newest release for the same Minecraft version and loader
 * that is newer than the installed file, or null.
 * @param {{latest: any, history?: any[], installed?: any}} entry
 * @returns {any|null}
 */
function availableUpdate(entry) {
  const installed = entry.installed;
  if (!installed) return null;
  const from = Date.parse(installed.publishedAt);
  // Never suggest a less stable build than the one in use.
  const limit = CHANNEL_RANK[installed.channel] || 0;
  const hit = releasesOf(entry).find((r) => Date.parse(r.publishedAt) > from
    && (CHANNEL_RANK[r.channel] || 0) <= limit
    && (installed.gameVersions || []).some((v) => matches(r, v, ''))
    && ((installed.loaders || []).length === 0 || installed.loaders.some((l) => matches(r, '', l))));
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
    for (const pair of Array.isArray(entry.compat) ? entry.compat : []) seen.add(pair.split('|')[0]);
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

/**
 * Count releases per channel. Unknown channels count as release, like the table badges.
 * @param {{channel: string}[]} releases
 * @returns {{release: number, beta: number, alpha: number}}
 */
function channelCounts(releases) {
  const counts = { release: 0, beta: 0, alpha: 0 };
  for (const r of releases) {
    const channel = r && (r.channel === 'beta' || r.channel === 'alpha') ? r.channel : 'release';
    counts[channel] += 1;
  }
  return counts;
}

/**
 * Whether the newest known release is more than a year old.
 * @param {{latest: any}} entry
 * @param {Date} now
 * @returns {boolean}
 */
function isStale(entry, now) {
  const published = Date.parse(entry.latest && entry.latest.publishedAt);
  return !Number.isNaN(published) && now.getTime() - published > STALE_DAYS * DAY_MS;
}

const insights = { isStale, supports, shortVersion, availableUpdate, compareVersions, releaseForVersion, collectVersions, averageGapDays, channelCounts };

if (typeof module !== 'undefined' && module.exports) {
  module.exports = insights;
} else {
  globalThis.ModTrackerInsights = insights;
}
})();
