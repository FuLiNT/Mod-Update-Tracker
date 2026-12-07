'use strict';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * Reduce a changelog in HTML to readable plain text. The result is only ever shown with
 * textContent, so this is for legibility, not for sanitising.
 * @param {string} html
 * @returns {string}
 */
function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/ul|\/ol)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (m, n) => (Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : m))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (m, name) => ENTITIES[name])
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * "version|loader" pairs supported by any of the releases. A release with no loader
 * information counts as "version|*".
 * @param {{gameVersions: string[], loaders: string[]}[]} releases
 * @returns {string[]}
 */
function compatOf(releases) {
  const set = new Set();
  for (const r of releases) {
    for (const v of r.gameVersions) {
      if (!/^\d+\.\d+(\.\d+)?$/.test(v)) continue;
      for (const loader of r.loaders.length ? r.loaders : ['*']) set.add(`${v}|${loader}`);
    }
  }
  return Array.from(set);
}

module.exports = { htmlToText, compatOf };
