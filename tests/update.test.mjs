// Tests for "New version ready" (src/lib/update.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mainScriptIn, isNewer } from '../src/lib/update.js';

const page = (code) => `<!doctype html><script type="module" crossorigin src="/assets/index-${code}.js"></script>`;

test('finds the main script in the page', () => {
  assert.equal(mainScriptIn(page('BdHJBgUe')), '/assets/index-BdHJBgUe.js');
  assert.equal(mainScriptIn('<html>no script</html>'), null);
});

test('a different main script means a newer version; the same one does not', () => {
  assert.equal(isNewer('/assets/index-OLD123.js', page('NEW456')), true);
  assert.equal(isNewer('/assets/index-SAME11.js', page('SAME11')), false);
  assert.equal(isNewer('', page('NEW456')), false);          // development: nothing to compare
  assert.equal(isNewer('/assets/index-OLD123.js', ''), false); // no signal / error page
});
