# Nightly backup

Every night at 02:30 (Phnom Penh time) a job on GitHub reads the whole household database — every entry, list, member and receipt photo — and saves it as one **locked** file. The last 14 nights are kept.

- **Read only.** The job uses a key that can read the database, not change it.
- **Locked.** Each file is packed and locked with your password (AES-256-GCM, the password stretched with scrypt). Without the password the file is unreadable; a wrong password or a damaged file gives an error, never wrong data.
- **Private.** Run it from a **private** repository. The app repository is public, so backups must not be kept there, even locked.
- **No billing needed.** Reading the database is free on the current plan.

## Files

| File | What it does |
|---|---|
| `backup.mjs` | Reads everything and writes the locked file |
| `open-backup.mjs` | Unlocks a file into readable JSON, to check it (changes nothing) |
| `restore.mjs` | Puts a backup back, every record with its own id. Shows what it would write; only writes with `--yes` |
| `lib.mjs` | The lock and unlock, shared by the three above |
| `nightly-backup.yml` | The GitHub schedule (goes in `.github/workflows/` of the private repository) |
| `test.mjs` | Tests for the lock (`npm test`) |

## One-time setup (the Admin does this; about 10 minutes)

1. **A read-only key.** In Google Cloud Console for project `family-1354-app-bb937`: IAM & Admin → Service Accounts → Create service account, name it `nightly-backup`, give it the single role **Cloud Datastore Viewer**. Then Keys → Add key → JSON. A file downloads — that is the key. Keep it private.
2. **A password.** At least 16 characters; a long random one from a password manager is best. Store it in the password manager — **without it no backup can ever be opened.**
3. **Two secrets** in the private repository: Settings → Secrets and variables → Actions → New repository secret:
   - `FIREBASE_SERVICE_ACCOUNT` — paste the whole content of the key file
   - `BACKUP_PASSWORD` — the password
4. Delete the downloaded key file from the computer once it is pasted.
5. Actions → Nightly backup → **Run workflow**, to check it works now rather than waiting for the night.

## Getting a backup back

1. Actions → a night's run → Artifacts → download, unzip → `family-backup-YYYY-MM-DD.ftfb`.
2. To look inside: `BACKUP_PASSWORD=... node open-backup.mjs family-backup-....ftfb out.json` — delete `out.json` afterwards; it holds the family's data in plain text.
3. To restore after a loss: needs a key that can **write** (role Cloud Datastore User), created for the day and deleted afterwards. `node restore.mjs file.ftfb` shows the count; add `--yes` to write. Records not in the backup are left alone.
