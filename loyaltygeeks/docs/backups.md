# Database backups and restore

The shared Neon database (LoyaltyGeeks in schemas `public` + `drizzle`, SignageGeeks in schema `signage`) is backed up **every day at 10:17 UTC (2:17 AM Vancouver)** by the GitHub Actions workflow [`Database backup`](../../.github/workflows/db-backup.yml).

- Each backup is a full `pg_dump`, encrypted with AES-256 using your `BACKUP_PASSPHRASE`.
- Copies are kept for **14 days** in GitHub (Actions > the run > Artifacts). This repo is public, so the encryption is what keeps the data private: never share the passphrase.
- Optional: a second copy goes to a Cloudflare R2 bucket, kept as long as you like (30 days suggested).
- Neon's own restore only goes back 6 hours on the free plan, so these daily copies are what lets you go back a day or more.

## One-time setup

1. **Database address.** Copy the same `DATABASE_URL` the `loyaltygeeks` Worker uses (Neon console > project > **Connect**). Pooled or direct both work; the scripts switch to the direct address on their own.
2. **Passphrase.** Make a long random passphrase (for example 5+ random words) and save it in your password manager. Without it the backups can't be opened.
3. In GitHub: **arsh981/attiregeeks > Settings > Secrets and variables > Actions > New repository secret**, add:
   - `BACKUP_DATABASE_URL` = the database address
   - `BACKUP_PASSPHRASE` = the passphrase
4. Test it: **Actions > Database backup > Run workflow**. It takes about a minute and the run shows an artifact named `db-backup-<date>`.

If a scheduled backup fails, GitHub emails you.

### Optional: also keep copies in Cloudflare R2

1. Cloudflare dashboard > **R2** > Create bucket, e.g. `attiregeeks-db-backups`.
2. Bucket > **Settings > Object lifecycle rules** > add a rule for prefix `db-backups/`: delete objects after 30 days.
3. R2 > **Manage API tokens** > Create token with **Object Read & Write**, limited to that bucket.
4. Add four more repository secrets: `R2_ACCOUNT_ID` (shown on the R2 overview page), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.

The next backup will also be uploaded to `db-backups/` in the bucket, and restores look there when a backup is no longer in GitHub.

## Restoring (putting data back to how it was)

1. GitHub > **Actions > Database restore > Run workflow**.
2. Fill in:
   - **Which backup**: `latest`, or a day like `2026-12-17` (the newest backup from that day), or an exact name like `db-backup-2026-12-17T1017Z`.
   - **What to put back**: `loyalty` (LoyaltyGeeks only, the usual choice), `signage` (SignageGeeks only), or `everything`.
   - **Confirm**: type `RESTORE`.
3. Run. It takes a minute or two.

What happens:

- First it saves the current data as `db-backup-before-restore-<time>` (kept 30 days). To undo the restore, run the restore again with that name as **Which backup**.
- Then it replaces the chosen part of the database with the backup, in one transaction: if anything goes wrong, nothing changes.
- Everything added or changed after the backup in that part (new customers, points, orders) is gone after the restore, except in the undo copy.

If a restore fails, the run log says why and the live data is untouched. The usual cause is a table added by a newer app update that points at restored tables; ask Claude to help in that case.

## Restoring from your own computer (advanced)

Needs the Postgres client tools (same major version as Neon) and `gpg`. Download the backup artifact from the Actions run and unzip it, then:

```bash
cd loyaltygeeks/scripts/db-backup
DATABASE_URL='postgresql://…' BACKUP_PASSPHRASE='…' ./restore.sh ~/Downloads/db-backup-2026-12-17T1017Z.dump.gpg loyalty
```

To look at old data without touching the live database, create an empty Neon branch (or local database) and point `DATABASE_URL` at it with `everything`.

## Notes

- GitHub pauses scheduled workflows in a public repo after 60 days without any commits. If backups stop, re-enable the workflow on the Actions tab.
- The scripts live in `loyaltygeeks/scripts/db-backup/`: `backup.sh`, `restore.sh`, `find-backup.sh`, `install-client.sh`.
