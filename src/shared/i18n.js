'use strict';

const locales = (typeof module !== 'undefined' && module.exports)
  ? { en: require('./locales/en'), tr: require('./locales/tr') }
  : globalThis.ModTrackerLocales;

/**
 * Translate a key. Unknown locale falls back to `en`; unknown key returns the key.
 * `{name}` placeholders are replaced from `params`; missing params stay as-is.
 * @param {'en'|'tr'} locale
 * @param {string} key
 * @param {Object<string, string|number>} [params]
 * @returns {string}
 */
function t(locale, key, params) {
  const table = locales[locale] || locales.en;
  const template = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key;
  return template.replace(/\{(\w+)\}/g, (match, name) => (
    params && Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  ));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { t, locales };
} else {
  globalThis.ModTrackerI18n = { t, locales };
}
