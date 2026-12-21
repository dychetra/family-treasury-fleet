// =====================================================================
// prices.js — the latest price of a US-listed stock, for the Investments
// screen. Source: Yahoo Finance's public chart feed (no key; about 15
// minutes delayed; unofficial, so it can stop — the app then keeps the
// last price it got). Only the stock symbols are sent to Yahoo: no
// names, no amounts, nothing about the family.
// Each price is remembered here for 10 minutes so Yahoo is not asked
// again every time someone opens the screen.
// =====================================================================
const KEEP_MS = 10 * 60 * 1000;
const MAX_SYMBOLS = 30;
const cache = new Map(); // symbol -> { at: when fetched, quote }

// Capital letters, no spaces, at most 30 different ones; anything odd is dropped.
export function cleanSymbols(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const s = String(raw || '').trim().toUpperCase();
    if (/^[A-Z][A-Z0-9.-]{0,9}$/.test(s) && !out.includes(s)) out.push(s);
  }
  return out.slice(0, MAX_SYMBOLS);
}

// One stock from Yahoo: { price, currency, at: 'YYYY-MM-DD' } or null if unknown.
async function fetchQuote(symbol, fetchFn) {
  // Yahoo writes share classes with a dash: BRK.B -> BRK-B
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol.replace(/\./g, '-')) + '?interval=1d&range=1d';
  const res = await fetchFn(url, { headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' } });
  if (!res.ok) return null;
  const meta = (await res.json())?.chart?.result?.[0]?.meta;
  const price = Number(meta?.regularMarketPrice);
  if (!(price > 0)) return null;
  const at = meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10) : '';
  return { price, currency: String(meta.currency || ''), at };
}

// Prices for a list of symbols: { AAPL: { price, currency, at }, ... }.
// A symbol Yahoo does not know, or that fails, is simply left out.
export async function getPrices(symbols, fetchFn = fetch, now = Date.now()) {
  const out = {};
  await Promise.all(cleanSymbols(symbols).map(async (s) => {
    const had = cache.get(s);
    if (had && now - had.at < KEEP_MS) { out[s] = had.quote; return; }
    try {
      const quote = await fetchQuote(s, fetchFn);
      if (quote) { cache.set(s, { at: now, quote }); out[s] = quote; }
      else if (had) out[s] = had.quote; // Yahoo failed: the last one we had
    } catch { if (had) out[s] = had.quote; }
  }));
  return out;
}
