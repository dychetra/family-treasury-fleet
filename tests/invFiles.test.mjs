// Files and photos kept with an investment: what is accepted, and why not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileKind, refusal, shownName, MAX_FILES, PDF_MAX_BYTES } from '../src/lib/invFiles.js';

test('investment files: a photo or a PDF is accepted, anything else is not', () => {
  assert.equal(fileKind({ type: 'image/jpeg', name: 'a.jpg' }), 'photo');
  assert.equal(fileKind({ type: 'image/heic', name: 'IMG_1.HEIC' }), 'photo');
  assert.equal(fileKind({ type: '', name: 'IMG_2.HEIC' }), 'photo');     // some phones give no type
  assert.equal(fileKind({ type: 'application/pdf', name: 'cert.pdf' }), 'pdf');
  assert.equal(fileKind({ type: '', name: 'Cert.PDF' }), 'pdf');
  assert.equal(fileKind({ type: 'application/vnd.ms-excel', name: 'a.xls' }), null);
  assert.equal(fileKind({ type: 'text/html', name: 'a.html' }), null);
  assert.equal(fileKind(null), null);
});

test('investment files: refused when too many, wrong kind, or a PDF too large', () => {
  const photo = { type: 'image/jpeg', name: 'a.jpg', size: 5000000 }; // a big photo is fine: it is shrunk
  assert.equal(refusal(photo, 0), '');
  assert.equal(refusal(photo, MAX_FILES - 1), '');
  assert.match(refusal(photo, MAX_FILES), /At most 5 files/);
  assert.match(refusal({ type: 'text/plain', name: 'a.txt', size: 10 }, 0), /Only photos and PDF/);
  assert.equal(refusal({ type: 'application/pdf', name: 'a.pdf', size: PDF_MAX_BYTES }, 0), '');
  assert.match(refusal({ type: 'application/pdf', name: 'a.pdf', size: PDF_MAX_BYTES + 1 }, 0), /too large/);
});

test('investment files: the name shown is the file name, kept short', () => {
  assert.equal(shownName({ name: ' cert.pdf ' }, 'pdf'), 'cert.pdf');
  assert.equal(shownName({ name: '' }, 'photo'), 'Photo');
  assert.equal(shownName({ name: 'x'.repeat(200) }, 'photo').length, 80);
});
