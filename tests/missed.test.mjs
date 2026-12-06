// Tests for "Missed calls" on Home (src/lib/missed.js).
// Run: node --test tests/missed.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missedAfter } from '../src/lib/missed.js';

const DAY = 86400000;
const now = 10 * DAY;

test('timed-out calls and calls the caller gave up on are missed; answered, declined and busy are not', () => {
  const calls = [
    { id: 'a', status: 'missed', createdAt: now - 1000 },
    { id: 'b', status: 'ended', createdAt: now - 2000 },                        // caller hung up while ringing
    { id: 'c', status: 'ended', createdAt: now - 3000, acceptedAt: now - 2500 }, // a normal finished call
    { id: 'd', status: 'declined', createdAt: now - 4000 },
    { id: 'e', status: 'busy', createdAt: now - 5000 },
    { id: 'f', status: 'ringing', createdAt: now - 100 }
  ];
  assert.deepEqual(missedAfter(calls, 0, now).map((c) => c.id), ['a', 'b']);
});

test('newest first; older than 3 days or already cleared are left out', () => {
  const calls = [
    { id: 'old', status: 'missed', createdAt: now - 4 * DAY },
    { id: 'seen', status: 'missed', createdAt: now - 2 * DAY },
    { id: 'new1', status: 'missed', createdAt: now - 3600000 },
    { id: 'new2', status: 'missed', createdAt: now - 60000 }
  ];
  assert.deepEqual(missedAfter(calls, now - DAY, now).map((c) => c.id), ['new2', 'new1']);
  assert.deepEqual(missedAfter(null, 0, now), []);
});
