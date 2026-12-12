# Turning on shared family data — your steps (about 15 minutes)

The code is ready. These steps happen in **your** Firebase account, so you do them.
Project: `family-1354-app-bb937` → https://console.firebase.google.com/project/family-1354-app-bb937

## 1. Back up the old phone data first
On each phone that has used the app: open it → Settings & Backup → **Download backup**
(old version: there is no backup button — just don't clear that phone's browser until step 6).

## 2. Turn on Firestore (the shared database)
Console → **Build → Firestore Database → Create database**
- Location: **asia-southeast1 (Singapore)** — closest to Cambodia. *This cannot be changed later.*
- Start in **production mode** (our rules replace the default in step 4).

## 3. Turn on sign-in
Console → **Build → Authentication → Get started → Sign-in method**
- Enable **Google**
- Enable **Email/Password** (for anyone without a Google account)
- **Settings → Authorized domains → Add domain:** `1354family.net` (and `www.1354family.net` if used; `1354.gechheng.shop` stays until every phone has moved)

## 4. Check the owner email, then deploy
`.env.local` (not shared, not in the app) has `OWNER_EMAIL=` — the **only** account allowed to
create the household. Change it if you will sign in with a different Google account.

```powershell
cd C:\Users\USER\Downloads\family-treasury-fleet
```
```powershell
npm run deploy
```
This builds the rules with your email, builds the app, and publishes both.

## 5. First sign-in (you)
Open https://1354family.net → **Continue with Google** (with the OWNER_EMAIL account)
→ **Create household**. You are the Admin.

## 6. Bring in the old data, then the family
- On the phone that has the old data: sign in → Settings & Backup → **Import the old data saved on this phone**
  (or **Import a backup file**). Approve family members *first* (next point) so their old entries can be
  matched to them. Importing twice overwrites — it never duplicates.
- Family members: send them the link; they sign in and tap **Ask to join**. You approve them in
  **Users & Roles** with a role (and a car for drivers). Check the email shown is really theirs.
- When the import looks right: Settings → **Remove old phone-only copy** on each phone.

## Good to know
- **Who sees what is enforced by Google's servers** (`firestore.rules.template`), not just hidden in the app.
  Drivers: only their own entries and car, no income, can't mark tax paid or check documents.
  Co-Admin: everything except investments, people and settings. Admin: everything.
- **Offline:** the app keeps working with no signal and uploads later ("not uploaded yet" shows on those rows).
- **Cost:** a family this size stays inside Firebase's free tier.
- **Privacy:** your figures are now stored by Google (Firebase) in the region you chose in step 2.
- **Testing changes locally** (needs Java 21): `npm run test:rules` checks the security rules.
