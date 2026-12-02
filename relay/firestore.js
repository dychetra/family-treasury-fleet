// =====================================================================
// firestore.js — read the household's data from the Worker, with the
// READ-ONLY key (a Google service account with the single role "Cloud
// Datastore Viewer" — the same kind of key as the nightly backup).
//
// 1. The key signs a short request; Google swaps it for a 1-hour pass.
// 2. With the pass, the lists are read through Firestore's web address.
// Firestore sends each value wrapped with its type ({"stringValue": "…"});
// plain() unwraps them into ordinary values.
// =====================================================================

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const enc = (o) => b64url(new TextEncoder().encode(JSON.stringify(o)));

// The service account's private key (PEM text) → a key the browser crypto can use.
async function importPrivateKey(pem) {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

// scope: what the pass allows — reading the database (default), or sending
// phone notifications ('https://www.googleapis.com/auth/firebase.messaging').
export async function accessToken(sa, fetchFn = fetch, now = Date.now(), scope = 'https://www.googleapis.com/auth/datastore') {
  const t = Math.floor(now / 1000);
  const head = enc({ alg: 'RS256', typ: 'JWT' });
  const claims = enc({ iss: sa.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 3600 });
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await importPrivateKey(sa.private_key), new TextEncoder().encode(head + '.' + claims));
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + claims + '.' + b64url(sig)
  });
  if (!res.ok) throw new Error('token ' + res.status);
  return (await res.json()).access_token;
}

// A Firestore value → an ordinary value.
export function plain(v) {
  if (!v || typeof v !== 'object') return v;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(plain);
  if ('mapValue' in v) return fields(v.mapValue.fields);
  return null;
}
const fields = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, x]) => [k, plain(x)]));
const docOf = (d) => ({ id: d.name.split('/').pop(), ...fields(d.fields) });

// Reads every record of one list (households/main/<name>), page by page.
export async function readList(project, token, name, fetchFn = fetch, base = 'https://firestore.googleapis.com') {
  const root = `${base}/v1/projects/${project}/databases/(default)/documents/households/main`;
  const out = [];
  let page = '';
  do {
    const res = await fetchFn(`${root}/${name}?pageSize=300${page ? '&pageToken=' + encodeURIComponent(page) : ''}`, { headers: { authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('read ' + name + ' ' + res.status);
    const body = await res.json();
    out.push(...(body.documents || []).map(docOf));
    page = body.nextPageToken || '';
  } while (page);
  return out;
}

// Reads one household's record and the lists the morning message needs.
export async function readHousehold(project, token, fetchFn = fetch, base = 'https://firestore.googleapis.com') {
  const root = `${base}/v1/projects/${project}/databases/(default)/documents/households/main`;
  const get = async (url) => {
    const res = await fetchFn(url, { headers: { authorization: 'Bearer ' + token } });
    if (!res.ok) throw new Error('read ' + res.status);
    return res.json();
  };
  const list = async (name) => {
    const out = [];
    let page = '';
    do {
      const body = await get(`${root}/${name}?pageSize=300${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
      out.push(...(body.documents || []).map(docOf));
      page = body.nextPageToken || '';
    } while (page);
    return out;
  };
  const household = fields((await get(root)).fields);
  // budgets now live in private/settings (Nov 2026); older data on the household record
  try { const priv = fields((await get(root + '/private/settings')).fields); if (priv.budgets) household.budgets = priv.budgets; } catch { /* not there yet */ }
  const names = ['shopping', 'plans', 'birthdays', 'recurring', 'vehicles', 'insurances', 'idDocs', 'transactions'];
  const lists = await Promise.all(names.map(list));
  return { household, ...Object.fromEntries(names.map((n, i) => [n, lists[i]])) };
}
