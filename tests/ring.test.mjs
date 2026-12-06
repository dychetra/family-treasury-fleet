// Tests for the ring's sound clip (src/lib/chime.js). Run: node --test tests/ring.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringSamples, ringWav, RING_RATE, RING_LOOP_S, RING_BURSTS, RING_BURST_S } from '../src/lib/chime.js';

const peak = (s, a, b) => { let m = 0; for (let i = Math.floor(a * RING_RATE); i < Math.floor(b * RING_RATE); i++) m = Math.max(m, Math.abs(s[i])); return m; };

test('the clip is one loop long: two loud bursts, quiet between and after', () => {
  const s = ringSamples();
  assert.equal(s.length, Math.round(RING_RATE * RING_LOOP_S));
  for (const at of RING_BURSTS) {
    const p = peak(s, at + 0.05, at + RING_BURST_S - 0.05);
    assert.ok(p > 0.8 && p <= 1, 'burst at ' + at + ' peaks at ' + p);
  }
  assert.equal(peak(s, RING_BURSTS[0] + RING_BURST_S + 0.01, RING_BURSTS[1] - 0.01), 0);
  assert.equal(peak(s, RING_BURSTS[1] + RING_BURST_S + 0.01, RING_LOOP_S), 0);
});

test('the WAV file has a correct header and the same sound', () => {
  const w = ringWav(), v = new DataView(w.buffer), s = ringSamples();
  const word = (at) => String.fromCharCode(...w.slice(at, at + 4));
  assert.equal(word(0), 'RIFF'); assert.equal(word(8), 'WAVE'); assert.equal(word(36), 'data');
  assert.equal(v.getUint32(24, true), RING_RATE);          // samples per second
  assert.equal(v.getUint16(22, true), 1);                  // one channel
  assert.equal(v.getUint16(34, true), 16);                 // 16-bit
  assert.equal(v.getUint32(40, true), s.length * 2);       // sound bytes
  assert.equal(w.length, 44 + s.length * 2);
  assert.equal(v.getUint32(4, true), w.length - 8);
  const i = Math.round(0.1234 * RING_RATE); // a moment inside the first burst that is not silent
  assert.notEqual(Math.round(s[i] * 32767), 0);
  assert.equal(v.getInt16(44 + i * 2, true), Math.round(s[i] * 32767));
});
