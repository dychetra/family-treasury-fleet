// Tests for the backup lock (lib.mjs). No database needed.  Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lock, unlock, toPlain, fromPlain } from './lib.mjs';

const PW = 'test-password-1234567890';
const sample = { a: 1, text: 'សួស្តី', list: [{ amount: 4.7 }], photo: 'data:image/jpeg;base64,AAAA' };

test('locks and unlocks to exactly the same data', () => {
  const file = lock(sample, PW);
  assert.ok(!file.toString('latin1').includes('photo'));  // nothing readable inside
  assert.deepEqual(unlock(file, PW), sample);
});
test('wrong password or a damaged file: an error, never wrong data', () => {
  const file = lock(sample, PW);
  assert.throws(() => unlock(file, PW + 'x'), /Wrong password/);
  const bad = Buffer.from(file); bad[bad.length - 1] ^= 1;
  assert.throws(() => unlock(bad, PW), /Wrong password, or the file is damaged/);
  assert.throws(() => unlock(Buffer.from('hello'), PW), /Not a family backup/);
});
test('refuses a short password', () => {
  assert.throws(() => lock(sample, 'short'), /at least 16/);
});
test('dates survive the round trip', () => {
  class FakeTs { constructor(d) { this.d = d; this.seconds = 1; } toDate() { return this.d; } static fromDate(d) { return new FakeTs(d); } }
  const plain = toPlain({ at: new FakeTs(new Date('2026-11-29T01:02:03Z')), n: 5 });
  assert.deepEqual(plain, { at: { _ts: '2026-11-29T01:02:03.000Z' }, n: 5 });
  assert.equal(fromPlain(plain, FakeTs).at.toDate().toISOString(), '2026-11-29T01:02:03.000Z');
});
