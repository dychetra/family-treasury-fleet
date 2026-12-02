// Tests for phone numbers and the Call link (src/lib/phone.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { telHref, validPhone } from '../src/lib/phone.js';

test('Cambodian numbers become +855 links; others kept; too short = no link', () => {
  assert.equal(telHref('012 345 678'), 'tel:+85512345678');
  assert.equal(telHref('+855 12 345 678'), 'tel:+85512345678');
  assert.equal(telHref('85512345678'), 'tel:+85512345678');
  assert.equal(telHref('+66 81 234 5678'), 'tel:+66812345678');
  assert.equal(telHref('123'), '');
  assert.equal(telHref(''), '');
  assert.equal(telHref('012-345-678'), ''); // dashes are not saved; no link
});

test('what may be saved', () => {
  assert.equal(validPhone('012 345 678'), true);
  assert.equal(validPhone('+855 12 345 678'), true);
  assert.equal(validPhone(''), true);                 // clearing it
  assert.equal(validPhone('12+34'), false);           // + only at the start
  assert.equal(validPhone('call me'), false);
  assert.equal(validPhone('0'.repeat(21)), false);    // too long
});
