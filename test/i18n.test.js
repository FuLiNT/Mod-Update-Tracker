'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { t, locales } = require('../src/shared/i18n');

test('en and tr define the same keys', () => {
  assert.deepEqual(Object.keys(locales.en).sort(), Object.keys(locales.tr).sort());
});

test('no value is an empty string', () => {
  for (const code of ['en', 'tr']) {
    for (const [key, value] of Object.entries(locales[code])) {
      assert.equal(typeof value, 'string', `${code}:${key}`);
      assert.notEqual(value.trim(), '', `${code}:${key}`);
    }
  }
});

test('tr differs from en for refresh.button', () => {
  assert.notEqual(t('tr', 'refresh.button'), t('en', 'refresh.button'));
});

test('placeholders are replaced', () => {
  assert.ok(t('en', 'refresh.lastChecked', { time: 'x' }).includes('x'));
  assert.ok(t('tr', 'refresh.lastChecked', { time: 'x' }).includes('x'));
});

test('missing param keeps placeholder', () => {
  assert.ok(t('en', 'refresh.lastChecked').includes('{time}'));
});

test('unknown locale falls back to en', () => {
  assert.equal(t('xx', 'app.title'), locales.en['app.title']);
});

test('unknown key returns the key', () => {
  assert.equal(t('en', 'nope'), 'nope');
});
