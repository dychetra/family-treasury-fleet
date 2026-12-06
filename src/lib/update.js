// =====================================================================
// update.js — "New version ready — Update".
//
// Phones often keep an app open in memory for days, so after a new version
// is published they keep showing the old one. Each published version loads
// a main script with its own name (assets/index-<code>.js). The app quietly
// reads the live page now and then — when it opens, when it comes back to
// the screen, and every 10 minutes — and if the live page names a different
// main script, a newer version is out: the app shows the Update bar.
// One tap: the offline helper fetches the new files and the app reloads.
// =====================================================================
import { useEffect, useState } from 'react';

// The main script named in a page's HTML, e.g. "/assets/index-BdHJBgUe.js".
export const mainScriptIn = (html) => (String(html || '').match(/\/assets\/index-[\w-]+\.js/) || [null])[0];

// Is the live page a different (newer) version than the one running?
export function isNewer(runningSrc, liveHtml) {
  const live = mainScriptIn(liveHtml);
  const mine = mainScriptIn(runningSrc);
  return !!(live && mine && live !== mine);
}

// The main script this page is running (none while developing).
const runningScript = () => document.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute('src') || '';

const AUTO = 'family_1354_auto_updated';

export function useUpdateReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const mine = runningScript();
    if (!mine) return; // development: nothing to compare
    let stop = false;
    let first = true; // the check made as the app opens
    const check = async () => {
      if (stop || document.visibilityState === 'hidden') return;
      try {
        const res = await fetch('/?v=' + Date.now(), { cache: 'no-store' });
        const newer = res.ok && isNewer(mine, await res.text());
        // Just opened, nothing typed yet: load the new version straight away, no tap needed.
        // Once per visit only (the note in sessionStorage), so it can never reload in a circle.
        if (newer && first && !sessionStorage.getItem(AUTO)) { sessionStorage.setItem(AUTO, '1'); updateNow(); return; }
        if (newer) setReady(true);
      } catch { /* no signal: try later */ }
      first = false;
    };
    check();
    const timer = setInterval(check, 10 * 60 * 1000);
    document.addEventListener('visibilitychange', check);
    return () => { stop = true; clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);
  return ready;
}

// "Update": ask the offline helper to fetch the new version, then reload.
export async function updateNow() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch { /* reload anyway */ }
  window.location.reload();
}
