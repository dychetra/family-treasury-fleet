# Family Treasury & Fleet — fixes (28-Nov-2026)

## Privacy
- No family names, PINs, plates, investments or policies are written into the code any more.
  The first person to open the app on a phone creates the Admin profile.
- PINs are stored as salted hashes, never shown (login screen and Users tab), and can only be reset.
- 5 wrong PINs lock that profile for 5 minutes.
- Still true: data lives only in each phone's browser, and the PIN screen is not real security
  against someone holding the unlocked phone. Real protection + sharing between phones = Firebase Auth + Firestore (next step).

## Accounting
- New **Transfer / Float** entry type. A float to a driver is no longer counted as income; the driver's
  spending from it is counted once, as an expense. The household view shows how much float drivers still hold.
- Cards and ledger show **one month** (month picker in the header).
- **Opening cash balance** (Settings) feeds the cash balance; "expected monthly income" is for comparison only.
- Dates use the phone's local time (entries before 7 am were going to the previous day).
- Exchange rate is editable (Settings) and each KHR entry keeps the rate it was logged at.
- Entries can be back-dated; deletes ask for confirmation.

## Nothing invented
- "Mark road tax paid" asks for the real receipt number (or none). No more made-up `GDT-2026-…` numbers.
- Documents start as **Not checked**; a manager marks them Checked (name + date recorded). No automatic "Verified".
- Road-tax banner comes from each vehicle's own due date (no fixed 2026 date or Prakas number).
- Receipt scan only fills the amount from a "Total" line and reads $ / ៛ from the receipt; otherwise asks you to type it.

## Usable tabs
- Fleet, Insurance, Investments, Property and Trips can now be added to, edited and deleted.
- Settings & Backup (Admin): download a backup file, restore from one, erase this phone.

## Upgrading phones that used the old version
On first open, old data is upgraded automatically: PINs hashed (old plain copy removed), entries with category
"Fuel / Trip Advance" turned into transfers, invented GDT receipt numbers cleared. Everything else is kept.

## Deploy
Superseded by the Firebase sync below: follow SETUP-FIREBASE.md and use `npm run deploy`
(it publishes the app AND the security rules together).

# Firebase sync (28-Nov-2026, second round)
- PIN sign-in replaced by **Google or email sign-in** (Firebase Authentication).
- Data now lives in **Firestore** and syncs live between the family's phones; works offline and uploads later.
- New people **ask to join**; the Admin approves them with a role and car (Users & Roles).
- Permissions are enforced by **server-side security rules** (`firestore.rules.template`), tested by
  `tests/rules.test.mjs` (10 tests, all pass on the local emulator).
- Settings → import the old phone-only data or a backup file into the shared household.
- `npm run deploy` publishes the app and the rules together. Setup steps: SETUP-FIREBASE.md.
