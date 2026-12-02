# Receipt relay (Claude)

The app's code is public, so the Claude API key cannot be in it. This small Cloudflare Worker holds the key. When someone scans a receipt:

1. The phone sends the photo here with the person's sign-in.
2. The relay checks the sign-in against Google's public keys, then asks the database whether this person is a household member (the database's own rules answer).
3. It sends the photo to **Claude** (model `claude-opus-5-5` by default), asking for the shop, date, total, currency, tax, discount, how it was paid, the items and a category. **Structured output** makes the answer always match one fixed shape (`RECEIPT_SCHEMA` in `worker.js`) — no free text to parse.
4. The app then **checks** the answer: do the items (plus tax, less discount) add up to the total? Is the date in the future or over a year old? Does the currency fit the amounts? Anything that does not fit is shown on the check card.

Nothing is stored on the relay. Photos over ~1.5 MB, other websites, people outside the family and more than 10 scans a minute from one person are refused. With no relay set up, no signal, Claude busy or declining, the app reads the receipt on the phone instead, and says so.

**If Claude declines a request** (rare for receipts), the API retries it on another Claude model by itself (`fallbacks: "default"`); only if that also declines does the phone reader take over.

**Cost (an estimate — check the Claude Console for real figures):** each receipt is one request — about 3,000 input tokens (the photo is most of it) and roughly 500–2,000 output tokens. At Claude Opus 5.5 prices ($4 input / $20 output per million tokens) that is about **US$0.03–0.06 per receipt**, so ~100 receipts a month ≈ US$3–6. Setting `CLAUDE_MODEL` to `claude-sonnet-5-5` roughly halves that; the app's *Receipt reading accuracy* card (History & Search) shows whether accuracy holds.

**Privacy:** each receipt photo is sent to Anthropic's API. Anthropic's commercial terms govern how API data is handled (by default it is not used for model training); read the current terms if this matters for your records. The relay sends only the photo — no names, no amounts from the app.

## One-time setup (the Admin; about 15 minutes, in the app's Terminal panel)

1. **Claude API key.** At console.anthropic.com → API Keys → Create key. Keep it private; do not paste it anywhere but step 4.
   Also set a **monthly spend limit** in the Console's limits / billing settings (e.g. US$10), so a mistake can never run up a large bill.
2. **Cloudflare account** (free) at dash.cloudflare.com.
3. In the Terminal panel, sign in to Cloudflare (a browser window opens to approve it):
   ```powershell
   cd C:\Users\USER\family-treasury-fleet\relay
   npm install
   npx wrangler login
   ```
4. Put the Claude key into Cloudflare. It asks for the key — paste it there (it is not shown and goes straight to Cloudflare, never into a file):
   ```powershell
   npx wrangler secret put ANTHROPIC_API_KEY
   ```
5. Deploy the relay:
   ```powershell
   npx wrangler deploy
   ```
   It prints the relay's address, e.g. `https://family-receipts.<name>.workers.dev`. Send that address to Claude: it goes into the app's settings (`VITE_RECEIPT_RELAY_URL`) and the app is rebuilt.

The other settings (`FIREBASE_PROJECT`, `ALLOWED_ORIGINS`, `CLAUDE_MODEL`, Telegram options) are in `wrangler.toml` and go up with `npx wrangler deploy`.

Never set `AUTH_EMULATOR`, `ANTHROPIC_BASE` or `FIRESTORE_BASE` online — they exist only for local tests (`dev-server.mjs`).

## Files

| File | What it does |
|---|---|
| `worker.js` | The relay: sign-in and member checks, the Claude request, the morning message |
| `package.json` | The relay's packages (the official Claude SDK, `@anthropic-ai/sdk`; `wrangler` to deploy) |
| `wrangler.toml` | Cloudflare settings and the daily timer |
| `test.mjs` | Tests: forged / expired sign-ins, strangers, other websites, big photos, what is sent to Claude, Claude down or declining (`npm test` here) |
| `digest.js`, `firestore.js`, `digest.test.mjs` | The morning Telegram message and its tests |
| `notify.js`, `notify.test.mjs` | Phone notifications for to-buy items (`/notify`) and their tests |
| `maturity.js`, `maturity.test.mjs` | Morning notifications to Admin / Co-Admin before a deposit matures, and their tests |
| `dev-server.mjs` | Runs the relay on this computer against the local test database and a fake Claude, for testing only |

## Phone notifications for to-buy items (optional)

When someone adds a to-buy item **For** a family member, that person's phone gets a notification ("Sam asked you to buy: Rice · 5 kg"), even with the app closed. Tapping it opens the to-buy list.

How it stays safe: the sender's phone calls the relay's `/notify` with the item's id only. The relay reads the item with the sender's own sign-in and checks it was added by the sender, is for someone else, is not yet bought and was added in the last 15 minutes. So a phone cannot send any text it likes, and each item notifies once. The relay then sends a short message through Google's **Firebase Cloud Messaging** (free) to that person's phones (`pushDevices/<uid>`, at most 5). No amounts are sent.

**Each person, once per phone:** open the to-buy list → **Turn on** → allow notifications. On **iPhone** (iOS 16.4 or later) the app must first be added to the Home Screen (Share → Add to Home Screen) and opened from there.

**One-time setup (the Admin):**

1. **Web push key (public).** Firebase Console → Project settings → **Cloud Messaging** → *Web configuration* → **Web Push certificates** → *Generate key pair*. Copy the long public key and send it to Claude: it goes in the app's settings as `VITE_FIREBASE_VAPID_KEY` and the app is rebuilt. This key is public by design.
2. **Sending key (private).** console.cloud.google.com → project *family-1354-app-bb937* → **IAM & Admin → Service Accounts → Create service account**, name `family-push`, role **Firebase Cloud Messaging API Admin** (nothing else) → Done. Open it → **Keys → Add key → Create new key → JSON**. A file downloads.
3. Put that file into Cloudflare (replace the file name), in the Terminal panel in the `relay` folder, then delete the downloaded file:
   ```powershell
   Get-Content "$HOME\Downloads\family-1354-app-bb937-XXXX.json" -Raw | npx wrangler secret put FCM_SERVICE_ACCOUNT
   ```
4. Put the new `/notify` code up:
   ```powershell
   npx wrangler deploy
   ```

Without these, nothing changes: the person still sees the item at the top of their list, on Home and in the reminder pop-up.

### Voice and video calls in the app

From the to-buy list, 📞 starts a voice call and 🎥 a video call with the other person on the item. The person called sees a ringing screen (and, with the app closed, a phone notification "📞 Incoming call"). The voice and picture go phone to phone, encrypted (WebRTC); the database only carries the ringing and the connection details (`calls/<id>`, readable only by the two people on the call).

On mobile data the two phones often cannot reach each other directly; then **Cloudflare's call relay (TURN)** passes the call along. Without it, calls work on most Wi-Fi but may fail on mobile data. To turn it on (Cloudflare dashboard, free up to 1,000 GB a month, then US$0.05 per GB — a family uses a tiny fraction):

1. dash.cloudflare.com → **Realtime** → **TURN Server** → **Create** (name `family-calls`). It shows a **Key ID** and an **API token** (shown once).
2. In the Terminal panel, in the `relay` folder (each command asks for the value; paste it):
   ```powershell
   npx wrangler secret put TURN_KEY_ID
   ```
   ```powershell
   npx wrangler secret put TURN_KEY_API_TOKEN
   ```
The relay's `/turn` then hands signed-in family members short-lived (12-hour) passes. If a call still cannot connect, the call screen offers "Call … by phone instead" (the phone number each person saved under More).

### Deposit maturity notifications (Admin and Co-Admin)

Every morning at 07:00 (Phnom Penh) the relay checks the investments. A deposit is notified on the day chosen in its **Remind me** setting (30 / 14 / 7 / 60 days before), a week before, the day before and on the day — to every Admin and Co-Admin phone that has notifications turned on. The message holds only the deposit's name and the date, never amounts.

It reads the investments, members and phones with the `family-push` key, so that account needs **one more role**: Google Cloud Console → **IAM & Admin → IAM** → `family-push@…` → ✏ → **Add another role** → **Cloud Datastore Viewer** (read-only) → **Save**. Nothing else to set up. (A separate read-only key in `FIREBASE_SERVICE_ACCOUNT`, if set, is used instead.)

## Morning message on Telegram (optional)

Every day at 07:00 (Phnom Penh) the same Worker sends the family Telegram group a short message: the to-buy list (and who each item is for), today's plans and birthdays, payments and renewals coming up, and budgets at 80 % or more. Amounts are left out unless `DIGEST_AMOUNTS` is `1`.

It reads the data with a **read-only** key (role *Cloud Datastore Viewer*, the same kind as the nightly backup) and changes nothing.

1. **Bot.** In Telegram, message **@BotFather** → `/newbot` → give it a name. It replies with a **bot token** — keep it private.
2. **Group.** Add the bot to the family group. Send any message in the group, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and copy the group's `chat.id` (a negative number).
3. In the Terminal panel (in the `relay` folder), add the secrets — each command asks for the value:
   ```powershell
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_CHAT_ID
   ```
   and the read-only key file (replace the file name):
   ```powershell
   Get-Content "$HOME\Downloads\family-1354-app-bb937-XXXX.json" -Raw | npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
   ```
4. `DIGEST_LANG` (`km` or `en`) and `DIGEST_AMOUNTS` (`0` or `1`) are in `wrangler.toml`; the daily timer (`0 0 * * *` = 07:00 in Phnom Penh) is there too. Run `npx wrangler deploy` again after changing them.

Reading uses about 1 database read per record per day — well inside the free allowance for a family.

## Who sees what in the Telegram message (security review, Nov 2026)

- `DIGEST_AUDIENCE` = `family` (default): only what every family member can already see in the app — the to-buy list, today's plans, birthdays, road tax and inspection dates.
- `DIGEST_AUDIENCE` = `managers`: also recurring payments, insurance renewals, ID / passport expiries and budgets. Use it **only** if the Telegram group contains just the Admin and Co-Admin.

## Limiting cost

The relay refuses more than 10 scans a minute from one person, but Cloudflare may run several copies of the relay, so this is a soft limit. The **monthly spend limit** in the Claude Console (setup step 1) is the hard stop.
