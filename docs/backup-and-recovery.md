# RAVELLE Workforce backup and recovery

## Current position on 3 December 2026

The private Sites project is `appgprj_6b0dd653bcb08191837e99a275ec46c6`. Sites reports a successful publication of version 6, source `7f36ed9b551878063a761e487f55ee170ad4afc9`, deployment `appgdep_6b0fee4db4d88191a9f5125015f05d7e`, environment revision 2. The application manifest assigns `DB` to D1 and `EVIDENCE` to R2. The published database viewer exposes 11 application tables. Sites handles invitations and sessions separately. A restored database alone cannot restore screenshot bytes or invitation grants.

The provider account, physical D1 ID, bucket name, underlying Worker name, isolated recovery targets and independent encrypted destination still need confirmation. Phase 1 used local synthetic resources. Phase 2 stopped at resource identification before reading production rows or objects. The following is the procedure for an authorised operator once the owner supplies the missing details.

## Inventory for the owner

Counts below come from the 2 December logical snapshot. Stage A verified the table names only. Every table uses an ID primary key. The three singleton tables use integer keys and the other tables use text keys.

| Table | Previous count | Ownership, contents and relationships |
|---|---:|---|
| people | 8 | Employee profiles, contact and account linkage. Personal data. Parent of shifts, requests and receipts. |
| models | 4 | Company-managed Model directory. Business data and parent of shifts and receipts. |
| shifts | 73 | Employee and Model assignments, scheduled times, actual clock times and revision. Business and personal attendance data. |
| events | 85 | Shift timeline linked to shift ID, including actors and correction details. Attendance audit history. |
| correction_requests | 1 | Employee and shift references, requested times, reason and administrator decision. Personal and audit data. |
| imports | 1 | Company schedule import receipt, actor, time and total. The receipt does not identify every resulting shift. |
| revenue_submissions | 2 | Financial record linked to shift, employee and Model. Stores amount in cents, status, reviewer and current private R2 key and MIME type. |
| revenue_audit | 4 | Financial audit trail linked to a submission. Before/after snapshots may reference earlier R2 objects. |
| config | 1 | Company attendance thresholds. Operational settings. |
| bootstrap | 1 | Initialisation marker. Operational state. |
| write_guard | 1 | Transaction guard. Operational state. |

Migration 0003 adds a write counter on the candidate branch. Use the migration history of the release being recovered. Employee account links belong in the database backup. Record provider access configuration and its recovery procedure separately under restricted access.

## Owner classification of the 2 December inventory

On 3 December 2026 the application owner explicitly confirmed the following records and edits were testing activity. This decision resolves their business provenance, including the unflagged shifts and manually reviewed receipts.

| Records in the snapshot | Classification | Scope of confirmation |
|---|---|---|
| 8 employee profiles | CONFIRMED DEMO | Includes the edited profile and its edit within these eight. |
| 4 Models | CONFIRMED DEMO | All four were test entries. |
| 73 shifts | CONFIRMED DEMO | Includes all six unflagged shifts. |
| 2 revenue submissions of USD 1,000 each | CONFIRMED DEMO | Includes the approved submission and the rejected submission. |
| 1 schedule import | CONFIRMED DEMO | Owner confirmed the associated import was testing activity. |
| 1 correction request | CONFIRMED DEMO | Owner confirmed the associated request was testing activity. |

Preserve these records, their audit trails, and current and historical screenshot bytes. The decision covers this snapshot cohort only. Reconcile record IDs against the verified restore before preparing any future cleanup proposal. Later records and separately inventoried events, audit rows, objects, and operational settings require their own evidence and retention review. The owner authorised classification only.

## Identify the source, target and custodian

1. Ask the Sites hosting administrator to map the published project, version and deployment to the Worker, Cloudflare account, D1 database ID and R2 bucket. Record the account and resource identifiers for each isolated target too. Compare the full identifiers and have the operator verify the staging bindings. Similar names and binding labels alone cannot establish isolation.
2. The owner designates a destination outside both the application workspace and the production Cloudflare account. Options include an encrypted owner-managed vault in a separate provider account or an encrypted, access-controlled offline copy. Record the location, custodian, people allowed to restore, key recovery method and retention period in the owner's private recovery register. Keep keys separate from backup files. The destination is currently unconfirmed.
3. Obtain the owner's approval for the source, targets, operator, export method and any interruption. Ask the provider whether its D1 export can block application requests. If a consistent database-and-bucket recovery point requires a write pause, request approval for its impact and duration first. Record the common recovery window in UTC.

## Provider export options investigated

Sites provisions resources behind the logical bindings. The version 6 runtime settings at revision 2 did not establish the physical D1 or R2 identifiers. The available Sites tools expose a database viewer and release metadata. The hosting administrator still needs to confirm the account, physical source resources and supported access or administrator-assisted export for this deployment.

Cloudflare documents a remote SQL export through Wrangler for D1. For R2 it supports paginated private listing with `ListObjectsV2` and retrieval with `GetObject` and `HeadObject`. These are potential operator paths once the deployment mapping, access and impact are confirmed. Preserve migration bookkeeping separately when the SQL export omits it. [D1 export documentation](https://developers.cloudflare.com/d1/best-practices/import-export-data/) · [R2 API support](https://developers.cloudflare.com/r2/api/s3/api/)

## Make and verify the backup

1. Use the provider-supported consistent D1 export or snapshot. Request schema, indexes, all rows, audit history and applied migration information. Record provider-managed metadata separately if the export omits it. Have the operator compare source and export counts at the same recovery point.
2. Obtain a complete private R2 listing with pagination. Back up the original bytes and exact keys, sizes, content types, HTTP and custom metadata. Record relevant versions where available. Use read-only source access. Capture each object's SHA-256 from its bytes. Record object count and total bytes. Do not substitute a listing, browser preview or ETag for a file-content checksum.
3. Reconcile all current submission keys and all historical audit attachment keys to the bucket manifest. Record missing objects, unexpected keys, duplicate references and metadata mismatches privately. Preserve unreferenced objects pending investigation. Verify the source set remained consistent across the export window.
4. Encrypt the database, object archive, private key-to-submission mapping and manifest. Transfer them to the approved independent destination under a new backup ID. Record source identifiers, UTC capture time, format, byte totals, checksums and operator. Keep the previous verified generation.
5. Retrieve the backup from that destination using the recovery operator's access. Verify ciphertext hashes against the independently retained manifest, decrypt in the isolated recovery environment, then verify the plaintext database and every object hash. Record who verified the results and when.

For example, these commands operate only on files in the isolated recovery directory. The first checks the downloaded files against a trusted checksum manifest. The second applies to a restored SQLite file. Expect an integrity result of `ok` and zero foreign-key violation rows.

```sh
sha256sum --check SHA256SUMS
sqlite3 -readonly restored.sqlite 'PRAGMA integrity_check; PRAGMA foreign_key_check;'
```

The [previous inventory](production-readiness.md) records a logical SQLite backup dated 2 December, with digest `53406041672a66fdd2b310c12cea81fa3dcd04779e65747e07702ca62d27fa93`. Its recorded path was in the earlier review workspace. That file was absent at the recorded path in Phase 2. Its custody, exact capture time and size require confirmation. It excluded provider migration bookkeeping, invitations and R2 bytes. Preserve it if located.

## Rehearse recovery

1. Reconfirm target identifiers immediately before each write. Use empty, private, independently identified D1 and R2 targets. Restore a schema-inclusive export once. For a data-only export, create the matching schema first. Reconcile applied migration state with the provider before starting the application.
2. Restore the object bytes at their original keys with their metadata. Re-list the target, compare counts and byte totals, and independently hash every retrieved object. Reconcile current and historical attachment references again.
3. Compare all table counts, schema, indexes, relationships and representative records against the source manifest. Check account links, attendance history, reviewer decisions and integer-cent totals grouped by approval status. Investigate any orphan or mismatch before accepting the restore.
4. On an approved isolated application, connect only the restored D1 and R2 bindings. Use the matching build, private access and independent test identities. Sites account IDs are scoped to each Site. Plan any mapping of restored profiles to test accounts on the isolated copy with owner approval. Keep production accounts intact.
5. Have an administrator and two separately authorised test employees verify access. Confirm administrator history, employee access to their own screenshot, denial of another employee's screenshot, anonymous denial, previews and downloaded bytes. Inspect historical keys privately if the UI only exposes the current image. Record expected and actual outcomes without publishing records, URLs or screenshots.
6. Record restore duration, recovery point, missing data and any discrepancies. The owner signs off after both storage systems and the application checks pass. A production cutover, production account changes or cleanup each require separate authorisation.

## Classification, cleanup and failures

Use exactly CONFIRMED DEMO, CONFIRMED REAL and UNRESOLVED in the private record register. Record a safe identifier, evidence, current status, dependencies and owner decision per record. A sample marker can establish the origin of a profile while a later edit or attached receipt still needs independent classification. Preserve every unresolved record, its parents, audit trail and current and historical evidence.

After a successful restore, prepare a read-only dry run on the restored copy using an explicit allowlist of confirmed demo IDs. Report matching counts by table, every retained inbound reference, before/after expected approved totals and evidence coverage. Exclude dependencies of retained records and required audit history. Attach integrity and foreign-key checks, count comparisons and an isolated rollback rehearsal to the proposal. The current proposal contains zero IDs. No dry run has been performed.

If a checksum fails, a key is missing, or a restore fails, preserve the failed copy and logs, restrict access, and keep the last verified generation. Recheck the source manifest, retrieve a fresh copy into a new location, and repeat verification. Use an earlier verified recovery point only after the owner accepts the resulting data gap. Agree backup frequency and periodic restore drills with the owner and record the next verification date.
