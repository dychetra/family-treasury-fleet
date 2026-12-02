// =====================================================================
// devices.js — which phones belong to whom, for notifications.
//
// A phone's notification address (token) can end up saved under more than
// one profile — for example when someone signs in on one phone as two
// different family members. Then that phone would get alerts meant for
// both. Rule: a phone belongs to the profile that LAST turned notifications
// on there (the newest "at"); older entries for the same phone are ignored.
// =====================================================================

// all: the pushDevices records [{ id: uid, devices: [{ token, lang, at }] }]
// Returns the phones of uid that still belong to uid (at most 5).
export function phonesFor(all, uid) {
  const owner = new Map(); // token -> { uid, at } of the newest registration
  for (const rec of all || []) {
    for (const d of rec?.devices || []) {
      if (!d || typeof d.token !== 'string' || !d.token) continue;
      const at = Number(d.at) || 0;
      const cur = owner.get(d.token);
      if (!cur || at > cur.at) owner.set(d.token, { uid: rec.id, at });
    }
  }
  const mine = (all || []).find((r) => r?.id === uid);
  return (mine?.devices || []).filter((d) => d && typeof d.token === 'string' && d.token && owner.get(d.token)?.uid === uid).slice(0, 5);
}
