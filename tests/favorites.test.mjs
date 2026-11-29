// Buy again (src/lib/favorites.js). Run: node --test tests/favorites.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { favKey, rankFavorites, suggest } from '../src/lib/favorites.js';

const favs = [
  { item: 'Rice', count: 9, lastAt: 5 }, { item: 'Eggs', count: 12, lastAt: 1 }, { item: 'Baby milk', count: 3, lastAt: 9, pinned: true },
  { item: 'Rice noodles', count: 2, lastAt: 2 }, { item: 'Fried rice sauce', count: 4, lastAt: 3 }, { item: 'អង្ករ', count: 6, lastAt: 4 }
];

test('one key per item, however it is typed', () => {
  assert.equal(favKey('  Rice  '), favKey('rice'));
  assert.equal(favKey('Rice   5kg'), 'rice 5kg');
  assert.equal(favKey('Oil 1/2 L'), 'oil 1-2 l');            // no "/" in a record id
  assert.equal(favKey('អង្ករ'), 'អង្ករ');                     // Khmer kept as it is
});

test('Buy again: pinned first, then most frequent; shows what is already on the list', () => {
  const r = rankFavorites(favs, [{ item: 'rice ' }]);
  assert.deepEqual(r.map((f) => f.item), ['Baby milk', 'Eggs', 'Rice', 'អង្ករ', 'Fried rice sauce', 'Rice noodles']);
  assert.equal(r.find((f) => f.item === 'Rice').onList, true);
  assert.equal(r.find((f) => f.item === 'Eggs').onList, false);
  assert.equal(rankFavorites(favs, [], 2).length, 2);
});

test('suggestions while typing: starts-with first, then contains; most used first', () => {
  assert.deepEqual(suggest(favs, 'ri').map((f) => f.item), ['Rice', 'Rice noodles', 'Fried rice sauce']);
  assert.deepEqual(suggest(favs, 'rice').map((f) => f.item), ['Rice noodles', 'Fried rice sauce']); // exact "rice" not offered again
  assert.deepEqual(suggest(favs, 'អង').map((f) => f.item), ['អង្ករ']);
  assert.deepEqual(suggest(favs, ' '), []);
});
