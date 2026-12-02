// Tests for "a phone belongs to the profile that last turned notifications on there" (relay/devices.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phonesFor } from '../relay/devices.js';

const all = [
  { id: 'chetra', devices: [{ token: 'A', at: 10 }, { token: 'B', at: 3 }] },
  { id: 'mollyka', devices: [{ token: 'B', at: 1 }, { token: 'C', at: 4 }] }, // B was Mollyka's, then Chetra signed in on it
  { id: 'kam', devices: [{ token: 'A', at: 2 }] }                            // A: Kam long ago, Chetra now
];
test('each phone goes to its newest profile only', () => {
  assert.deepEqual(phonesFor(all, 'chetra').map((d) => d.token), ['A', 'B']);
  assert.deepEqual(phonesFor(all, 'mollyka').map((d) => d.token), ['C']);
  assert.deepEqual(phonesFor(all, 'kam').map((d) => d.token), []);
  assert.deepEqual(phonesFor(all, 'nobody'), []);
});
