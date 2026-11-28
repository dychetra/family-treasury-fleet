// =====================================================================
// privacy.js — two protections for a phone that other people may pick up.
//
// 1. HIDE AMOUNTS: every money figure shows as •••• until switched back.
//    Remembered on this phone only (localStorage), not shared.
// 2. AUTO SIGN-OUT: after X minutes without a tap, the app signs out, so
//    the next person must sign in again. Also applies when the app is
//    re-opened later. Off by default; chosen per phone.
// =====================================================================
import { useEffect, useState } from 'react';

const HIDE_KEY = 'family_1354_hide_amounts';
const LOCK_KEY = 'family_1354_autolock_min';
const ACTIVE_KEY = 'family_1354_last_active';
export const LOCK_CHOICES = [0, 5, 15, 30]; // minutes; 0 = off

// A tiny shared "store": a value in localStorage plus everyone who wants to
// re-draw when it changes (same pattern as the language switch).
function makeStore(key, parse, initial) {
  const read = () => { const v = localStorage.getItem(key); return v === null ? initial : parse(v); };
  const listeners = new Set();
  return {
    get: read,
    set(v) { localStorage.setItem(key, String(v)); listeners.forEach((fn) => fn(v)); },
    use() {
      const [v, setV] = useState(read);
      useEffect(() => { listeners.add(setV); return () => listeners.delete(setV); }, []);
      return v;
    }
  };
}

const hide = makeStore(HIDE_KEY, (v) => v === 'true', false);
export const isHidden = hide.get;
export const setHidden = hide.set;
export const useHidden = hide.use;
export const MASK = '••••';

const lock = makeStore(LOCK_KEY, (v) => Number(v) || 0, 0);
// Changing the setting counts as activity, so switching it on never signs out at once.
export const setLockMinutes = (m) => { localStorage.setItem(ACTIVE_KEY, String(Date.now())); lock.set(m); };
export const useLockMinutes = lock.use;

// Signs out after `minutes` without activity. signedInAt = when this
// sign-in happened (ms), so an old "last active" time from before a fresh
// sign-in never throws the person straight back out.
export function useIdleSignOut(minutes, signedInAt, onSignOut) {
  useEffect(() => {
    if (!minutes) return;
    const limit = minutes * 60000;
    let lastWrite = 0;
    const lastActive = () => Math.max(Number(localStorage.getItem(ACTIVE_KEY)) || 0, signedInAt || 0);
    const check = () => {
      const last = lastActive();
      if (last && Date.now() - last > limit) {
        localStorage.removeItem(ACTIVE_KEY);
        onSignOut();
        return true;
      }
      return false;
    };
    // Note activity, at most every 15 s (writing on every tap is wasteful).
    const mark = () => {
      if (Date.now() - lastWrite < 15000) return;
      lastWrite = Date.now();
      localStorage.setItem(ACTIVE_KEY, String(lastWrite));
    };
    // Coming back to the app: check how long it was away before counting this as activity.
    const onVisible = () => { if (document.visibilityState === 'visible' && !check()) mark(); };

    if (!check()) mark(); // re-opened after a long time? sign out first.
    const events = ['pointerdown', 'keydown', 'scroll'];
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, 30000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, mark));
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [minutes, signedInAt, onSignOut]);
}
