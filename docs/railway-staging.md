# Railway staging

Use the `railway-staging` branch and an empty PostgreSQL 17 service in a dedicated Railway staging environment. The web service runs Node 24. The existing React UI and workforce API share one origin. PostgreSQL owns workforce records, approval decisions, sessions, queued emails, synchronization checkpoints and private evidence bytes. The application container has no persistent file dependency.

## Create the staging environment

1. In the owner's Railway workspace create a staging environment with its own PostgreSQL service and persistent database volume. Put the application and database in the same environment. Keep the database private. Start with one application replica.
2. Connect a web service to the private GitHub repository and select the reviewed branch/commit. Use controlled deploys. The Dockerfile runs `npm ci`, `npm run build` and prunes build dependencies. The image starts as the unprivileged node user. Railway supplies `PORT`. The health path is `/healthz`.
3. Generate a Railway HTTPS hostname for staging. Set the following service variables before starting the web process. Open each environment's variables separately.

| Variable | Value |
|---|---|
| DATABASE_URL | Private Railway PostgreSQL reference, commonly `${{Postgres.DATABASE_URL}}`. Use the actual service name. |
| APP_ORIGIN | Exact generated HTTPS staging origin, without a trailing slash. Reset, activation and verification links use this origin. |
| APP_SECRET | Unique random secret per environment. Generate with `openssl rand -hex 32` and save in the owner's secret manager and Railway variables. |
| RAVELLE_OWNER_EMAIL | `sitra.studioxi@gmail.com` |
| RESEND_API_KEY | Resend sending-access API key restricted to the verified sending domain where available. Store only in service secrets. |
| MAIL_FROM | Verified sender such as `RAVELLE <notifications@your-verified-domain>`. The owner inbox may receive notifications independently of the sender domain. |
| MAIL_PAUSED | `false` for delivery. Set `true` in isolated restoration drills. Jobs then stay queued. |

4. Use a sender domain already verified in the owner's Resend account, or obtain approval for the sender-domain DNS records separately. Resend exposes a transactional HTTPS API with idempotency keys. Each message persists in the database with a retry time and attempt count. Check logs and the provider delivery dashboard for rejections, bounces and delivery. No applicant gains access on mail failure.
5. Start the service. Migrations run in filename order under a PostgreSQL transaction and advisory lock. The migration ledger stores checksums. Add migrations as new files under `server/migrations`. Keep applied files immutable. Startup aborts on a mismatched checksum. The Sites migrations under `drizzle` belong to its separate runtime.
6. From the staging web service shell run `npm run bootstrap-owner`. This queues a one-hour setup link to the configured owner. A repeat can reissue setup before activation. After activation use password reset. Public registration cannot claim this mailbox. Sign in through **Administrator sign in** and open **Account approvals**.
7. Register an employee and an administrator with distinct test inboxes. Confirm receipt of verification mail and open each link, then press confirm. Verify that both registrations stay blocked until an intentional owner decision. Approve one, reject the other, check decision delivery, reset a password and sign out. Do a shift, screenshot, revenue review and export, then restart and redeploy the same commit. Recheck byte-identical evidence, approved totals and employee isolation. Monitor storage size, connection count, health errors and deferred email jobs. Record the staging URL, commit, test outcomes and recovery point privately.

Railway provides generated hostnames and custom-domain TLS. It also offers domain purchases and DNS management for domains bought through Railway. An existing domain can stay with its current registrar and be connected later through Railway's custom-domain verification. Reserve `ravelleworkforce.app` for a separately authorized production cutover. [Railway domains](https://docs.railway.com/networking/domains/railway-domains) · [Custom domains](https://docs.railway.com/networking/domains/working-with-domains) · [Resend sending API](https://resend.com/docs/api-reference/emails/send-email)

## Authentication and data

The application reconstructs the workforce identity from an approved account's database session. HTTP input cannot assign a role. Only the owner can decide an application, including an administrator request. The requested role is included in email verification, and the decision records the reviewer and time. Single-use signed verification, activation and reset links expire after one hour. Passwords use a random salt and scrypt. Logout and reset revoke server-side sessions. Sessions last eight hours, with a Secure, HttpOnly, SameSite cookie. Public account forms have same-origin checks, input limits and database rate limits. Access to employee data is checked again against the active linked workforce profile.

A new staging database starts with empty business tables. Seed mode, the legacy Sites service bearer and externally supplied identity headers are unavailable in the Railway server. The owner-confirmed legacy test inventory stays preserved with its audit history and files. The existing Sites provider must still identify the physical D1/R2 resources and provide an export path before legacy recovery or cleanup. [Legacy inventory and recovery](backup-and-recovery.md)

Private screenshots are limited to PNG/JPEG, 4 MiB each. PostgreSQL stores their bytes in a private table. The receipt, its private evidence and the audit entry commit in one transaction. Old evidence remains available for retention. Only the authenticated application authorizes downloads. Monitor database volume growth and backup duration. An object store could be introduced if image volume eventually makes database backups impractical.

## Backup and recovery

Enable Railway PostgreSQL volume backups and review the plan's retention and recovery options. The owner can also export a consistent PostgreSQL custom-format archive with standard client tools. It includes the application schema, evidence bytes, historical evidence, migrations, sessions and email queue. Store an encrypted independent copy in owner-controlled storage. Keep secrets and recovery codes in a separate restricted vault. Record the source, commit, PostgreSQL version, backup time, digest, custodian and last successful restore. [Railway PostgreSQL backups](https://docs.railway.com/guides/postgres-backups-restores)

Run commands from a trusted operator workstation or environment with authorized PostgreSQL connectivity. Configure libpq service entries `ravelle_source` and `ravelle_restore` with separate hosts/databases and owner-managed credentials. Use a password file with restricted permissions. The restore target must be a newly created, empty, isolated database. Check the resolved endpoint and database name first. Use a client compatible with the server major version.

```sh
umask 077
backup_dir=$(mktemp -d)
PGSERVICE=ravelle_source pg_dump --format=custom --file="$backup_dir/workforce.dump"
(cd "$backup_dir" && sha256sum workforce.dump > workforce.sha256)
pg_restore --list "$backup_dir/workforce.dump" > "$backup_dir/archive.list"
```

Encrypt the archive with the owner's approved backup system, copy it off-platform, then independently retrieve and decrypt it on the restore host. From the retrieved archive directory:

```sh
sha256sum -c workforce.sha256
PGSERVICE=ravelle_restore pg_restore --dbname='service=ravelle_restore' --exit-on-error --single-transaction --no-owner --no-acl workforce.dump
```

Run the matching release privately with its restore DATABASE_URL, a separate APP_SECRET and MAIL_PAUSED=true. Restrict ingress to the recovery team. Compare per-table counts, approval history, sums of approved cents and saved byte digests for private screenshots to the backup manifest. Verify employee/administrator access separately. A drill with synthetic accounts can use the full application login flow. Protect a restore of real accounts as production-sensitive. Review restored sessions, old tokens and queued mail before authorizing any production recovery. Reconcile writes after the recovery point and record the recovery time and data loss interval.

To roll back code, redeploy the last verified commit compatible with the applied schema. A Railway application rollback does not rewind PostgreSQL. Restore only to a separate database first and obtain approval before redirecting a live service. Keep Railway configuration, Git commit, installed migration versions and sender-domain setup in the recovery register.

## Reproduce the checks

`npm ci` and `npm run verify` run the application suite and Sites migration metadata check. For the Railway tests, provide `RAVELLE_TEST_PG` as a loopback-only PostgreSQL maintenance connection whose test role can create databases, then run `npm run test:railway`. The test creates uniquely named synthetic databases. Set `PG_QA_BIN` to a directory with pg_dump/pg_restore to run the isolated restore drill. Set `RAVELLE_QA_TOOLS` to an isolated installation of playwright-core and `CHROMIUM_BIN` to Chromium to run mobile-browser login/approval-history/logout. The mail transport is intercepted during automated tests. Use controlled recipient inboxes for provider acceptance in Railway.
