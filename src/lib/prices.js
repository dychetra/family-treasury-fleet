// =====================================================================
// prices.js — latest stock prices for the Investments screen.
// The app asks the family's relay (relay/prices.js), which asks Yahoo
// Finance: about 15 minutes delayed, and it can be unavailable. So the
// last prices received are kept on this device and shown with their
// date until newer ones arrive. Only stock symbols are sent.
// =====================================================================
import { useEffect, useState } from 'react';
import { auth } from './firebase.js';
import { RELAY_URL } from './receiptAI.js';
import { autoPriced } from './investments.js';

const KEY = 'family_1354_stock_prices';
const FRESH_MS = 10 * 60 * 1000; // do not ask again within 10 minutes

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

async function fetchPrices(symbols) {
  const token = await auth.currentUser?.getIdToken();
  if (!RELAY_URL || !token) throw new Error('not available');
  const res = await fetch(RELAY_URL.replace(/\/$/, '') + '/prices', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ symbols })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.prices) throw new Error(body.error || 'relay ' + res.status);
  return body.prices;
}

// Prices for the stocks in the list: { AAPL: { price, currency, at }, ... }.
// Starts with what this device remembers, then refreshes in the background.
export function useStockPrices(list) {
  const symbols = [...new Set((list || []).filter(autoPriced).map((i) => String(i.symbol).toUpperCase()))].sort();
  const wanted = symbols.join(',');
  const [prices, setPrices] = useState(() => load().prices || {});
  useEffect(() => {
    if (!wanted) return undefined;
    const saved = load();
    const fresh = saved.at && Date.now() - saved.at < FRESH_MS && wanted.split(',').every((s) => saved.prices?.[s]);
    if (fresh || (typeof navigator !== 'undefined' && navigator.onLine === false)) return undefined;
    let live = true;
    fetchPrices(wanted.split(',')).then((got) => {
      const all = { ...(load().prices || {}), ...got };
      try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), prices: all })); } catch { /* storage full: still show them */ }
      if (live) setPrices(all);
    }).catch(() => { /* no signal or Yahoo down: the remembered prices stay */ });
    return () => { live = false; };
  }, [wanted]);
  return prices;
}
