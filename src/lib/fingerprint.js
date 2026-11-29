// =====================================================================
// fingerprint.js — unlock the app with the phone's fingerprint or face.
//
// How it works: the browser asks the phone (WebAuthn) to make a key for
// this app on this phone that only the owner's fingerprint / face can use.
// To unlock, the app asks the phone to use that key; the phone checks the
// fingerprint itself. The fingerprint never leaves the phone.
//
// What it is — and is not: a SCREEN LOCK on this phone. It covers the app
// after the idle time; the sign-in stays active underneath, and the check
// is done on the phone only (no server). Someone with the phone unlocked
// and technical tools could get past it. The family's data itself is
// protected by the sign-in and the database rules, as before. For full
// protection on a shared phone, use auto sign-out instead (switch the lock
// off). "Use password instead" signs out.
// Remembered per phone (localStorage); set up again on a new phone.
// =====================================================================
import { useEffect, useState } from 'react';

const CRED_KEY = 'family_1354_fp_cred';   // the key's id on this phone
const LOCKED_KEY = 'family_1354_locked';  // '1' while locked (survives closing the app)

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

// Does this phone have a fingerprint / face sensor the browser can use?
export async function fingerprintAvailable() {
  try {
    return !!(window.PublicKeyCredential && await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch { return false; }
}

// ---------- a tiny shared store, so every screen re-draws together ----------
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());
const read = () => ({ enabled: !!localStorage.getItem(CRED_KEY), locked: localStorage.getItem(LOCKED_KEY) === '1' && !!localStorage.getItem(CRED_KEY) });
export function useFingerprint() {
  const [s, set] = useState(read);
  useEffect(() => { const fn = () => set(read()); listeners.add(fn); return () => listeners.delete(fn); }, []);
  return s;
}

// Set up on this phone: the phone asks for the fingerprint / face once.
export async function enableFingerprint(user) {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: random(32),
      rp: { name: 'Family Treasury & Fleet', id: location.hostname },
      user: { id: new TextEncoder().encode(String(user.id)).slice(0, 64), name: user.email || user.name || 'family', displayName: user.name || 'Family' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000
    }
  });
  if (!cred) throw new Error('cancelled');
  localStorage.setItem(CRED_KEY, b64url(cred.rawId));
  notify();
}

export function disableFingerprint() {
  localStorage.removeItem(CRED_KEY);
  localStorage.removeItem(LOCKED_KEY);
  notify();
}

export function lockNow() {
  if (!localStorage.getItem(CRED_KEY)) return;
  localStorage.setItem(LOCKED_KEY, '1');
  notify();
}

// Unlock: the phone checks the fingerprint / face. Resolves true if it matched.
export async function unlockWithFingerprint() {
  const id = localStorage.getItem(CRED_KEY);
  if (!id) return false;
  const res = await navigator.credentials.get({
    publicKey: {
      challenge: random(32),
      allowCredentials: [{ type: 'public-key', id: fromB64url(id) }],
      userVerification: 'required',
      timeout: 60000
    }
  });
  // The phone only answers after checking the person (userVerification:
  // required); flags byte bit 2 = "user verified".
  const flags = res && new Uint8Array(res.response.authenticatorData)[32];
  if (!res || !(flags & 0x04)) return false;
  localStorage.removeItem(LOCKED_KEY);
  notify();
  return true;
}

// Leaving the lock by signing out: clear the lock so the next sign-in is clean.
export function clearLock() {
  localStorage.removeItem(LOCKED_KEY);
  notify();
}
