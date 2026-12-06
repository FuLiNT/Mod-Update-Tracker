'use strict';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MONTH_MS = 30 * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

// Largest unit first; the first one whose absolute value is >= 1 wins.
const UNITS = [
  ['year', YEAR_MS],
  ['month', MONTH_MS],
  ['day', DAY_MS],
  ['hour', HOUR_MS],
  ['minute', MINUTE_MS],
];

/**
 * Format an ISO date as text relative to `now`, localized.
 * Future dates clamp to "now". Invalid dates return an empty string.
 * @param {string} isoDate
 * @param {Date} now
 * @param {'en'|'tr'} locale
 * @returns {string}
 */
function relativeTime(isoDate, now, locale) {
  const then = new Date(isoDate).getTime();
  if (Number.isNaN(then)) {
    return '';
  }
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const elapsed = Math.max(0, now.getTime() - then);
  for (const [unit, size] of UNITS) {
    const value = Math.floor(elapsed / size);
    if (value >= 1) {
      return rtf.format(-value, unit);
    }
  }
  return rtf.format(0, 'second');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { relativeTime };
} else {
  globalThis.ModTrackerRelativeTime = { relativeTime };
}
