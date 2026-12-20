# Scalpel runbook: keeping the live site safe

Live site: https://scalpel-plum.vercel.app · Hosting: Vercel (project `scalpel`, region sin1) · Database: Neon Postgres, free plan.
All data on the site is fictional. This page says what to do when something goes wrong, and which settings only the owner can change.

## 1. Health and monitoring

- `GET /api/health` answers `{"ok":true}` without touching the database. Point a free uptime monitor (for example UptimeRobot or Better Stack, 5-minute checks) at it. It is safe to ping often.
- `GET /api/health?db=1` also checks the database. Do **not** put this on a frequent monitor: each check wakes Neon and spends the free plan's 100 compute hours a month.
- Logs: the app writes one JSON line per notable event (`sign_in`, `slowed`, `action_failed`, `backup_exported`). Open Vercel, the project, **Logs**, and filter by `event`. Hobby plan logs are kept for a short time only.
- Admin page (`/admin`, sign in as Asha): database connected, storage meters, the newest security events, the database fingerprint, and **Download backup**.

## 2. Backups

Neon's free plan can only rewind the last **6 hours** (Neon console, Branches, Restore). For anything older you need your own copy:

1. Weekly, and before any reset you may regret: Admin page, **Download backup**. Keep the file somewhere private.
2. The file holds every table: the case record, bell messages, the demo clock, History and security events.

## 3. Restoring a backup

Always restore into a spare Neon branch first, check it, then switch.

1. Neon console: create a branch (for example `restore-test`) from `main`. Copy its connection string.
2. On your laptop, in the repo folder `apps/web`, check the file only:
   `set DATABASE_URL=<the branch's connection string>` then `node scripts/restore.mjs C:\path\scalpel-backup-YYYY-MM-DD.json`
   It checks that the record's links are unbroken and prints what it would restore and to which database host.
3. Run it again with `--yes` at the end to replace that branch's contents.
4. Point a local `npx next dev` (or a preview with `PREVIEW_USES_DB=1`) at that branch, sign in as Meera and run the record check on the Compliance page. It must say the record is intact.
5. If it is right, restore into the live branch the same way (or make the restored branch the primary one in Neon).

## 4. Disaster plan

| What happened | First step | Then |
| --- | --- | --- |
| Site down (uptime monitor alerts) | Vercel, Deployments: is the latest deployment red? | Promote the last green deployment ("Instant Rollback"). |
| Every save fails | Admin page: is the database near 1 GB? | Download a backup, then Reset (it empties the record, keeps History). |
| Data wrong or wiped by mistake | Less than 6 hours ago: Neon, Branches, Restore to a time before it. | Older: restore the newest backup (section 3). |
| Database password leaked | Neon: reset the role's password. | Update DATABASE_URL in Vercel and redeploy. Everyone is signed out (the sign-in key is made from it). |
| Someone floods the site | Vercel, Firewall: add a rate-limit or block rule for their address. | The app already slows any address past 40 changes a minute and caps the record at 8,000 entries. |
| A library has a security bug | Merge Dependabot's pull request once CI is green. | Check the live site. |

## 5. Settings only the owner can change

- **ADMIN_PASSCODE** (Vercel, Settings, Environment Variables, Production): 8+ characters. Asha's sign-in then needs it. Redeploy after setting it.
- **Firewall rule** (Vercel, the project, Firewall, Configure): a rule limiting each address to, say, 300 requests a minute. The Hobby plan allows 3 custom rules.
- **Preview database**: done in code (20 Dec). Vercel previews share the live database settings, so `databaseUrl()` in lib/server/store.ts gives previews the in-memory desk. To test a preview against a real database, give Preview its own Neon branch URL and set `PREVIEW_USES_DB=1` for Preview only.
- **Least-privilege database role** (optional): in Neon, create a role that can read and write the tables but not drop them, and use it in `DATABASE_URL`. The app creates its tables on first start, so start once with the owner role first.
- **Uptime monitor**: sign up for a free monitor on `/api/health` and set its alert to your email or phone.
