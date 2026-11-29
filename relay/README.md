# Receipt relay (Gemini)

The app's code is public, so the Gemini key cannot be in it. This small Cloudflare Worker holds the key. When someone scans a receipt:

1. The phone sends the photo here with the person's sign-in.
2. The relay checks the sign-in against Google's public keys, then asks the database whether this person is a household member (the database's own rules answer).
3. It sends the photo to Gemini, asking for the shop, date, total, currency, tax, discount, how it was paid, the items and a category, in a fixed shape.
4. The app then **checks** the answer: do the items (plus tax, less discount) add up to the total? Is the date in the future or over a year old? Does the currency fit the amounts? Anything that does not fit is shown on the check card.

Nothing is stored on the relay. Photos over ~1.5 MB, other websites, people outside the family and more than 10 scans a minute from one person are refused. With no relay set up, no signal or Gemini down, the app reads on the phone as before.

**Privacy:** each receipt photo goes to Google. On Gemini's free tier Google may use what is sent to improve its products; on the paid tier it does not. For family financial records, the paid tier is recommended (it needs a Google billing account; a receipt costs well under one US cent).

## One-time setup (the Admin; about 10 minutes)

1. **Gemini key.** Google AI Studio → Get API key → create a key. Keep it private.
2. **Cloudflare account** (free) at dash.cloudflare.com.
3. **Create the Worker:** Workers & Pages → Create → Worker → name it `family-receipts` → Deploy. Then **Edit code**, replace everything with the contents of `worker.js`, and Deploy.
4. **Settings → Variables and Secrets** on the Worker, add:
   - `GEMINI_API_KEY` — type **Secret** — the key from step 1
   - `FIREBASE_PROJECT` — `family-1354-app-bb937`
   - `ALLOWED_ORIGINS` — `https://1354.gechheng.shop,https://family-1354-app-bb937.web.app,https://family-1354-app-bb937.firebaseapp.com`
   - `GEMINI_MODEL` — `gemini-3.6-flash` (change here if Google retires it)
5. Copy the Worker's address (e.g. `https://family-receipts.<name>.workers.dev`) and send it to Claude: it goes into the app's settings (`VITE_RECEIPT_RELAY_URL`) and the app is rebuilt.

Never set `AUTH_EMULATOR`, `GEMINI_BASE` or `FIRESTORE_BASE` online — they exist only for local tests (`dev-server.mjs`).

## Files

| File | What it does |
|---|---|
| `worker.js` | The relay |
| `wrangler.toml` | Settings, for deploying from a computer with `npx wrangler deploy` instead of pasting |
| `test.mjs` | Tests: forged / expired sign-ins, strangers, other websites, big photos, Gemini down (`node --test relay/test.mjs`) |
| `dev-server.mjs` | Runs the relay on this computer against the local test database, for testing only |
