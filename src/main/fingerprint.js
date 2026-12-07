'use strict';

const M = 0x5bd1e995;

const isSpace = (b) => b === 9 || b === 10 || b === 13 || b === 32;

/**
 * CurseForge's file fingerprint: MurmurHash2 with seed 1 over the file's bytes,
 * ignoring tab, line feed, carriage return and space.
 * @param {Buffer} data
 * @returns {number} unsigned 32-bit
 */
function fingerprint(data) {
  let length = 0;
  for (let i = 0; i < data.length; i += 1) if (!isSpace(data[i])) length += 1;
  let hash = 1 ^ length;
  let block = 0;
  let bits = 0;
  for (let i = 0; i < data.length; i += 1) {
    const byte = data[i];
    if (isSpace(byte)) continue;
    block |= byte << bits;
    bits += 8;
    if (bits === 32) {
      let k = Math.imul(block, M);
      k = Math.imul(k ^ (k >>> 24), M);
      hash = Math.imul(hash, M) ^ k;
      block = 0;
      bits = 0;
    }
  }
  if (bits > 0) hash = Math.imul(hash ^ block, M);
  hash = Math.imul(hash ^ (hash >>> 13), M);
  return (hash ^ (hash >>> 15)) >>> 0;
}

module.exports = { fingerprint };
