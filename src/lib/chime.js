// =====================================================================
// chime.js — a short sound (and a buzz) when someone asks you to buy
// something while the app is open. The phone notification (public/sw.js)
// plays the phone's own sound; this covers the app being on screen.
//
// Only NEW items count: what is already on the list when the app opens,
// items you added yourself, and items for someone else stay quiet.
// Phones only allow sound after the person has tapped the app once, so the
// very first chime after opening may be silent (the buzz still works).
// =====================================================================
import { useEffect, useRef } from 'react';

// The items a new list adds that are asked of me by someone else.
export function newlyAskedOfMe(seenIds, list, meId) {
  return (list || []).filter((x) => !seenIds.has(x.id) && !x.done && x.forMemberId === meId && x.addedById !== meId);
}

// Two soft notes (no sound file to download).
let ctx = null;
export function playChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    ctx = ctx || new Ctx();
    if (ctx.state === 'suspended') ctx.resume();
    [[880, 0], [1320, 0.16]].forEach(([freq, at]) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t0 = ctx.currentTime + at;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.4);
    });
  } catch { /* no sound on this phone — fine */ }
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* no buzz — fine */ }
}

// list: the to-buy list (null until loaded). Chimes once per new item asked of me.
export function useAskedChime(list, meId) {
  const seen = useRef(null);
  useEffect(() => {
    if (!list || !meId) return;
    if (seen.current === null) { seen.current = new Set(list.map((x) => x.id)); return; } // what was there at opening: quiet
    const fresh = newlyAskedOfMe(seen.current, list, meId);
    list.forEach((x) => seen.current.add(x.id));
    if (fresh.length) playChime();
  }, [list, meId]);
}
