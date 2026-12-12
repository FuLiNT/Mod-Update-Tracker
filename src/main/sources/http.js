'use strict';

// Fetching and tidying shared by the smaller sources.
const { makeError, codeForStatus } = require('./errors');

async function getJson(url, fetchFn, init) {
  let res;
  try {
    res = await fetchFn(url, init);
  } catch (err) {
    throw makeError('NETWORK', err && err.message);
  }
  if (!res.ok) throw makeError(codeForStatus(res.status), `HTTP ${res.status}`);
  try {
    return await res.json();
  } catch (err) {
    throw makeError('UNKNOWN', err && err.message);
  }
}

const httpsOrNull = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : null);
const count = (value) => (value !== null && Number.isFinite(Number(value)) ? Number(value) : null);
const dated = (value) => !Number.isNaN(Date.parse(value));

// A value that goes into a request path must have the shape it claims.
function checked(value, pattern) {
  const text = String(value);
  if (!pattern.test(text)) throw makeError('NOT_FOUND');
  return text;
}

const release = (fields) => ({
  id: '', versionName: '', publishedAt: '', gameVersions: [], channel: 'release', loaders: [], requires: [], ...fields,
});

const person = (source, creatorId, name, iconUrl) => ({ source, creatorId: String(creatorId), name, iconUrl: httpsOrNull(iconUrl) });

// One after another, so one that is gone does not hide the others.
async function each(ids, load) {
  const found = [];
  for (const id of ids.slice(0, 100)) {
    try {
      found.push(await load(id));
    } catch (err) {
      // Left out.
    }
  }
  return found;
}

module.exports = { getJson, httpsOrNull, count, dated, checked, release, person, each };
