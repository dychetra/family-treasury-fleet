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
// Phones (iPhone above all) keep a web app silent until the person has
// tapped it once. On the first tap anywhere, open the sound and play a
// silent moment, so the ring and chimes can be heard later.
export function unlockAudio() {
  const go = () => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      ctx = ctx || new Ctx();
      ctx.resume?.();
      const b = ctx.createBuffer(1, 1, 22050), src = ctx.createBufferSource();
      src.buffer = b; src.connect(ctx.destination); src.start(0);
    } catch { /* no sound on this phone */ }
    ['pointerdown', 'touchend', 'keydown'].forEach((e) => window.removeEventListener(e, go, true));
  };
  ['pointerdown', 'touchend', 'keydown'].forEach((e) => window.addEventListener(e, go, true));
}
// iPhone: a web app's sound is muted by the side "silent" switch unless the app says it is
// playing something that must be heard. While a call rings (and for the ring test) we say so;
// afterwards it goes back to normal, so the to-buy chime still respects silent mode.
// Phones without this setting ignore it.
export function ringSession(on) {
  try { if (navigator.audioSession) navigator.audioSession.type = on ? 'playback' : 'auto'; } catch { /* not supported */ }
}
// Coming back to the app (for example by tapping the call notification) the phone may have put
// the sound to sleep: wake it, so the ring is heard without another tap where the phone allows.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { try { if (document.visibilityState === 'visible') ctx?.resume?.(); } catch { /* fine */ } });
}
// The "Test the ring" link: straight from a tap, so the phone always allows it.
export function testRing() {
  wakeAudio();
  ringSession(true);
  playRing();
  setTimeout(() => ringSession(false), 1500);
}
// Open the sound now (call this straight from a tap, before anything waits).
export function wakeAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    ctx = ctx || new Ctx();
    ctx.resume?.();
  } catch { /* no sound on this phone */ }
}
// The ringback tone the caller hears while the other phone rings:
// 425 Hz for one second, then quiet (the usual phone ringing sound).
export function playRingback() {
  try {
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 425;
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.03);
    gain.gain.setValueAtTime(0.3, t0 + 0.95);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.0);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 1.05);
  } catch { /* no sound — fine */ }
}
// The ring for an incoming call: "ring-ring", loud, like a telephone.
// Two bursts of 0.4 s, each a mix of two tones small phone speakers play
// well (950 + 1400 Hz), with a fast flutter so it cuts through room noise.
// Much louder than the to-buy chime below; a limiter keeps it from crackling.
export const RING_BURSTS = [0, 0.55];   // when each burst starts (seconds)
export const RING_BURST_S = 0.4;         // how long a burst lasts
export function playRing() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    ctx = ctx || new Ctx();
    if (ctx.state === 'suspended') ctx.resume();
    const limiter = ctx.createDynamicsCompressor();
    limiter.connect(ctx.destination);
    for (const at of RING_BURSTS) {
      const t0 = ctx.currentTime + at, t1 = t0 + RING_BURST_S;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(1.0, t0 + 0.02);
      gain.gain.setValueAtTime(1.0, t1 - 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t1);
      // the flutter: the loudness wobbles 25 times a second, like a bell being struck
      const wobble = ctx.createOscillator(), depth = ctx.createGain(), flutter = ctx.createGain();
      wobble.frequency.value = 25; depth.gain.value = 0.35; flutter.gain.value = 0.65;
      wobble.connect(depth).connect(flutter.gain);
      gain.connect(flutter).connect(limiter);
      wobble.start(t0); wobble.stop(t1 + 0.05);
      for (const freq of [950, 1400]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        osc.connect(gain);
        osc.start(t0); osc.stop(t1 + 0.05);
      }
    }
  } catch { /* no sound on this phone — fine */ }
  try { navigator.vibrate?.([400, 150, 400]); } catch { /* no buzz — fine */ }
}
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
      gain.gain.exponentialRampToValueAtTime(0.6, t0 + 0.02);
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
