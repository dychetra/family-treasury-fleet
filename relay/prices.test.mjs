// Tests for the stock price lookup (prices.js). No internet: Yahoo is a stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSymbols, getPrices } from './prices.js';

const asked = [];
const yahoo = (prices) => async (url) => {
  asked.push(String(url));
  const sym = decodeURIComponent(String(url).split('/chart/')[1].split('?')[0]);
  if (!(sym in prices)) return new Response('{}', { status: 404 });
  return new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: prices[sym], currency: 'USD', regularMarketTime: 1797627600 } }] } }));
};

test('symbols: capitals, no duplicates, odd ones dropped, at most 30', () => {
  assert.deepEqual(cleanSymbols([' aapl ', 'AAPL', 'brk.b', 'A B', '../x', '', null, '1ABC']), ['AAPL', 'BRK.B']);
  assert.equal(cleanSymbols(Array.from({ length: 50 }, (_, i) => 'S' + i)).length, 30);
  assert.deepEqual(cleanSymbols('AAPL'), []);
});

test('prices: one per known symbol, with currency and date; unknown ones left out', async () => {
  const out = await getPrices(['aapl', 'BRK.B', 'NOPE'], yahoo({ AAPL: 250.5, 'BRK-B': 480 }), 1_000_000);
  assert.deepEqual(out, { AAPL: { price: 250.5, currency: 'USD', at: '2026-12-18' }, 'BRK.B': { price: 480, currency: 'USD', at: '2026-12-18' } });
  assert.ok(asked.some((u) => u.includes('/chart/BRK-B?')));       // Yahoo's spelling
  assert.ok(asked.every((u) => u.startsWith('https://query1.finance.yahoo.com/'))); // sent nowhere else
});

test('prices: remembered for 10 minutes, then asked again; a failure keeps the last one', async () => {
  asked.length = 0;
  await getPrices(['MSFT'], yahoo({ MSFT: 400 }), 5_000_000);
  await getPrices(['MSFT'], yahoo({ MSFT: 999 }), 5_000_000 + 9 * 60_000);
  assert.equal(asked.length, 1);
  const later = await getPrices(['MSFT'], yahoo({ MSFT: 410 }), 5_000_000 + 11 * 60_000);
  assert.equal(later.MSFT.price, 410);
  const down = await getPrices(['MSFT'], async () => { throw new Error('down'); }, 5_000_000 + 30 * 60_000);
  assert.equal(down.MSFT.price, 410);
});
