# Independent database backups

Do **not** downgrade based on the presence of this workflow. First make an encrypted offsite backup and obtain a successful **production-data portable restore check**. Synthetic CI is evidence about the tooling, not proof that the production database can be recovered. As of implementation, this environment has no database connection credential and cannot read GitHub Actions secrets (403); a production backup and restore have not been performed here.

## Production backup from the public repository

Hyperion's PWA repository is public. The GitHub workflow deliberately skips public repositories, so run production backups from a trusted machine with encrypted storage and private credentials. Use the existing exporter rather than moving secrets into the public repository. For scheduling, run the same commands on a private runner you control with a failure alert and a separate encrypted destination.

On the trusted machine, configure the database URL, CA certificate and age keys as described below. Use a fresh, private output directory outside the checkout. Export and restore using the same pinned prerequisites as the isolated drill.

```sh
node scripts/independent-database-backup.mjs backup /private/fresh-backup/database.tar.age
node scripts/independent-database-backup.mjs restore-drill /private/fresh-backup/database.tar.age
```

### Storage recovery drill

Use the Supabase S3 endpoint and a dedicated backup credential stored on the trusted machine. Configure a private `rclone` remote named `hyperion-source` using the [Supabase S3 settings](https://supabase.com/docs/guides/storage/s3/authentication). Keep source and test destination credentials separate. Inventory all buckets and compare per-bucket counts and bytes to Storage metadata. As of November 29, production contains `question-banks` and `question-bank-media`. Include any new buckets in the next backup.

In Bash, with a fresh directory on an encrypted disk, copy the two buckets and compare their actual contents with the source. Run during a quiet window with uploads paused if possible. If either check reports a difference, repeat from a clean directory after writes settle. The database dump and object copy are separate operations.

```sh
set -euo pipefail
umask 077
for bucket in question-banks question-bank-media; do
  rclone copy "hyperion-source:$bucket" "/private/fresh-backup/storage/$bucket"
  rclone check --download "hyperion-source:$bucket" "/private/fresh-backup/storage/$bucket"
done
tar -C /private/fresh-backup -cf - storage |
  age -e -r "$BACKUP_AGE_RECIPIENT" -o /private/fresh-backup/storage.tar.age
```

Store both ciphertext archives together outside Supabase, along with the backup date and reviewed bucket inventory. Retain the key separately. Decrypt the Storage archive on the trusted machine into an empty directory. Restore its files through the Storage API or S3 into fresh buckets in a separate disposable project, then compare the decrypted files against that project with `rclone check --download`. This verifies bytes and paths. Restore and check bucket privacy, RLS, content metadata and access through the app separately. Where restored database rows already reference these paths, reconcile them through Storage and verify that metadata and underlying files agree. Keep the source project out of the restore configuration.

With the November inventory, the initial Storage copy plus full source comparison transfers approximately **43 MB** from production, before request overhead. Repeating that daily would use about **1.29 GB per 30 days** at today's size. Measure database dump traffic separately and include both in the Free egress budget when choosing a recurring backup schedule.

## Schedule, privacy and retention

`Private database backup and restore check` runs daily at 19:23 UTC (03:23 Manila), or manually from Actions on `main`. GitHub schedules can be delayed; they are not a guaranteed 24-hour RPO. Overlapping runs queue. It fails visibly if credentials, export, encryption, upload or restoration fail; do not interpret a skipped job as success. Enable GitHub Actions failure notifications for your account and check the latest successful run before any downgrade. GitHub can disable scheduled workflows; monitor the schedule and artifact timestamps.

Only age-encrypted `database.tar.age` is uploaded, to a supported **private** repository's Actions artifacts, for **7 days**. Artifact download requires repository access. The workflow refuses forks/public repositories. A ciphertext archive is retained before the restore check, so failed recovery checks do not discard the exported recovery point. Plaintext, keys and private subprocess errors stay in temporary runner files and are removed; no customer data is included in workflow summaries. GitHub-hosted runners are destroyed after jobs. Do not run this workflow on shared/self-hosted runners.

The full row data is transferred from Supabase once per backup; portable rows are extracted locally. Database export traffic still consumes Supabase egress: check the Free allowance against actual export size and app traffic before downgrading. If daily backups exceed that allowance, choose a deliberate schedule/plan tradeoff rather than silently losing recovery points. Private Actions minutes and artifact storage have account quotas and can incur charges if billing allows it. These backups are independent of Supabase, but share your GitHub account's availability and access. Download a verified encrypted copy at least every few days to private offline storage or a separately controlled private drive; Actions artifacts expire. No automatic deletion of existing production records or prior backups is performed by these scripts. GitHub expiration removes only these new artifacts under its retention policy.

## Secure configuration (required once)

Set these values in the trusted local environment. For private CI, store them as Actions secrets in the private backup repository. The checked-in workflow also verifies its repository name; a dedicated private copy must pin that guard to its own repository and keep the privacy and branch checks.

| Secret | Value |
| --- | --- |
| `BACKUP_DATABASE_URL` | Production **session pooler** URL from Supabase Connect, port 5432, database `postgres`, username `postgres.evnjoezffghtrzqacwcj`, existing URL-encoded database password, and `?sslmode=verify-full`. A direct `db.evnjoezffghtrzqacwcj.supabase.co:5432` URL with username `postgres` also works on IPv6-capable runners. Transaction pooler port 6543 is refused. |
| `BACKUP_DATABASE_CA_CERT` | PEM server root certificate downloaded from this project’s Supabase Database settings. This is a public CA certificate, not a private key. The export container mounts it read-only and verifies the server hostname against it. |
| `BACKUP_AGE_RECIPIENT` | age public key starting `age1`, generated on your own trusted computer. |
| `BACKUP_AGE_IDENTITY` | Matching private key starting `AGE-SECRET-KEY-`, used only to decrypt for the isolated restore test. |

Generate keys with `age-keygen -o hyperion-backup.key`; derive the recipient with `age-keygen -y hyperion-backup.key`. Save the private key in your password manager **and** an offline recovery location before adding the CI secret. Do not commit it, put it in a public variable, or send it in chat. Losing the key makes backups unrecoverable. CI holds a decrypt key to test recovery; anyone who can change trusted workflow code may exfiltrate CI secrets. Restrict repository write access and protect `main` accordingly. A key change requires preserving old keys for older artifacts.

Use the existing database password from your password manager; **do not reset production credentials casually**. The service-role API key and Supabase personal access token are not database passwords. The export connection performs read-only queries through a controlled PostgreSQL 17 client, with certificate verification enforced even though CLI 2.122.0 drops URL TLS parameters when constructing its own container, and the full archive explicitly enforces a read-only session. Never use an unverified TLS workaround if certificate validation fails.

If using the workflow in a configured private backup repository, run it manually on `main`. Require all steps to pass, including the restored-row check. Download the encrypted artifact, retain its workflow URL/date/commit, and verify you can decrypt it from your separate offline key copy on a trusted machine. Ensure the next scheduled run also succeeds. Until then, independent scheduled backups are **not established**.

## Contents and consistency

The encrypted tar contains:

- `database.dump`: unfiltered PostgreSQL 17 custom-format database export. This is one consistent PostgreSQL snapshot across schemas, including custom database objects, Auth, Storage metadata, migration history and extension-owned configuration where PostgreSQL permits export. It is not a physical cluster backup.
- `roles.sql`, `schema.sql`: Supabase CLI 2.122.0 portable role/schema exports, retaining application RLS, grants, triggers and functions. The CLI filters managed schemas and reserved roles to support restoring onto another Supabase instance.
- `data.sql`: COPY data extracted locally from the full archive for `public`, `auth` and `storage`, excluding Auth/Storage platform migration and vector bookkeeping tables. It deliberately excludes schedules, pending HTTP queues and Vault data from the portable drill. All application tables currently live in `public`; update this list if adding application schemas.
- `manifest.json`: timestamps, source project/commit, file SHA-256 checksums and order-independent hashes/row counts for every portable COPY table. This stays encrypted too.

Portable data comes from the full archive’s consistent snapshot; only roles and portable schema are exported separately. Avoid schema migrations during export; any schema/data incompatibility must fail the restore check. Large exports can time out after 20 minutes or hit GitHub storage quotas; a failed run is not a backup success.

A dump does **not** include Storage object bytes, Edge Function secrets, OAuth/SMTP settings, JWT keys, platform configuration, or the project's external Vault/column-encryption root key. `database.dump` may contain encrypted Vault values but is not sufficient to decrypt them on a new project. Preserve those keys/settings securely outside this repository, and reconfigure integrations and schedules separately. Preserve the question-bank source separately and use the Storage recovery drill above for the live object bytes before downgrading. Do not treat Storage metadata as file recovery.

## Restore drill and incident recovery

Prerequisites: Docker, Node 24, `age`, and Supabase CLI **2.122.0**. Use a clean trusted machine with no valuable local Supabase stack on default ports. The drill does **not** accept a remote restore URL. It creates a uniquely named `hyperion-backup-drill-*` stack locally, decrypts and checksum-verifies the downloaded archive, stops API/Auth/Storage services and disconnects the restore database from all Docker networks, then uses the isolated container’s local administrative role to restore roles/schema/portable data transactionally with triggers suppressed, and re-exports the restored rows. It compares exact per-table COPY contents independent of row order and sequence values. Any missing table, changed field, error or Auth/Storage version mismatch fails the drill. It then destroys **only its disposable local stack**, including its volumes.

```sh
# Set BACKUP_AGE_IDENTITY securely in the environment without printing it.
node scripts/independent-database-backup.mjs restore-drill /private/path/database.tar.age
```

This proves the portable business/Auth/Storage rows can be restored. It does **not** prove the entire unfiltered database archive can be replayed onto managed Supabase, that external encryption keys work, or that Storage files exist. CLI/platform schema versions may differ: never delete failing records or ignore restore errors to obtain a green run. Resolve the compatibility problem in an isolated destination and repeat the check.

For a real incident, restore to a **new isolated project**, never overwrite the source. Follow [Supabase's backup/restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore). Enable matching extensions, reconcile managed Auth/Storage versions, preserve custom policies/triggers on managed schemas from the full archive, and restore migration history separately from that archive. The `database.dump` TOC (`pg_restore --list`) is the recovery reference for configuration omitted by the portable CLI. Full archive restoration is operator-led because managed roles/extensions differ between destinations; do not apply raw `pg_restore --clean` to production.

Before accepting recovery, verify table contents/counts, sequence values, RLS and role grants, user sign-in, saved session/bookmark/mistake history, order status and entitlement expiry. Reconfigure external secrets without printing them. Keep production payment/webhook/cleanup/reconciliation jobs disabled on the recovery project; use synthetic providers only. Do not redirect live users until recovery is independently verified.

## Local regression

```sh
node scripts/tests/independent-backup-test.mjs
node scripts/tests/independent-backup-roundtrip.mjs
```

The round-trip creates only synthetic local data. It covers export, ciphertext privacy, wrong-key rejection, immutable recovery output, and actual local Supabase restoration. The PR workflow runs it without production secrets. Routine verification uses no Supabase diagnostic-log queries.
