// =====================================================================
// favorites.js — "Buy again": the family's usual purchases.
//
// Every time something is put on the to-buy list, it is also counted in
// a shared list of usual items (households/main/favorites), one record
// per item name, keeping how often it was needed, the last amount and the
// shop. From that:
//   * the Buy again row: ★ pinned items first, then the most frequent,
//     then the most recent — one tap puts an item back on the list
//   * suggestions while typing "What to buy?"
// The same item written differently ("Rice", "rice ") counts as one.
// =====================================================================

// One key per item name: lower case, single spaces, no slashes (Firestore
// ids cannot contain "/"), at most 80 characters.
export const favKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/\//g, '-').slice(0, 80);

// openItems: what is on the to-buy list now (not bought yet).
export function rankFavorites(list, openItems = [], limit = 12) {
  const onList = new Set(openItems.map((x) => favKey(x.item)));
  return [...(list || [])]
    .filter((f) => f.item)
    .sort((a, b) => (b.pinned === true) - (a.pinned === true) || (b.count || 0) - (a.count || 0) || (b.lastAt || 0) - (a.lastAt || 0))
    .slice(0, limit)
    .map((f) => ({ ...f, onList: onList.has(favKey(f.item)) }));
}

// Matches while typing: names starting with what was typed first, then
// names containing it; most frequent first. Nothing for under 1 letter.
export function suggest(list, typed, limit = 5) {
  const q = favKey(typed);
  if (!q) return [];
  const starts = [], has = [];
  for (const f of list || []) {
    const k = favKey(f.item);
    if (k === q) continue; // already exactly what was typed
    if (k.startsWith(q)) starts.push(f);
    else if (k.includes(q)) has.push(f);
  }
  const byUse = (a, b) => (b.count || 0) - (a.count || 0);
  return [...starts.sort(byUse), ...has.sort(byUse)].slice(0, limit);
}
