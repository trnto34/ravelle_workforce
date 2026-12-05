# Production readiness review · 2 December 2026

This report records the 2 December review. The subsequent [owner classification](backup-and-recovery.md) confirms the listed test records, and [Railway staging](railway-staging.md) describes the new hosting target.

**NOT READY FOR PRODUCTION.** The release candidate builds and passes the checks below. The existing private Site still holds mixed development and manually entered records. The release gate is data classification, verified off-workspace recovery of both storage systems, and an acceptance run with real invited accounts. This review did not release code to Sites or change production records, environment variables, access rules, or DNS.

## Architecture and inventory

| Layer | What actually runs |
|---|---|
| Browser | React and React DOM 19.3.1, bundled by esbuild 0.25.12. Hash-based role navigation, same-origin fetch, private assets, self-hosted fonts. The spreadsheet/PDF bundle loads on demand. |
| Backend | JavaScript ES-module Cloudflare Worker with a native Fetch handler. No separate Express server or Next.js runtime. Site dispatch supplies verified identity headers. |
| Database | Managed Cloudflare D1 (SQLite), binding DB. Prepared statements and atomic batches implement access checks and writes. SQLite foreign keys, check constraints, unique submission-per-shift, unique pending correction and query indexes supplement the API. D1 does not implement employee row-level security independently of the Worker. |
| Authentication | Invitation-only ChatGPT Sites, provider-managed sessions and sign-out. The administrator is matched by verified email; an active employee links by registered email to their stable subject. No local password database or app-managed reset flow. |
| Evidence | Private Cloudflare R2, binding EVIDENCE. The Worker authorizes each read against the submission owner or administrator. PNG/JPEG, up to 4 MiB, opaque object keys, private no-store responses. |
| Integrations | Optional privileged server bearer for integration clients; Discord employee mapping when the trusted integration supplies a registered Discord ID. No bot process in this repo. No external exchange-rate service. No cloud schedule attached at inspection. Attendance/no-show checks run on requests; open revenue pages refresh automatically. |
| Other packages | Temporal polyfill 0.5.1, ExcelJS 4.4.0, jsPDF 4.2.1, Lucide React 0.552.0. Development uses Drizzle Kit 0.31.11, Drizzle ORM 0.45.4, jsdom 27.4.0 and Node's test runner. Exact versions and transitive dependencies are in package-lock.json. |
| Releases | Private Sites version 6 was live when inspected. Source preparation is on the GitHub production-readiness branch. Worker, frontend assets, migration SQL and manifest ship in one archive. |

## Live cleanup inventory

Two bounded, complete scans of the 11 exposed application tables matched before backup. Counts describe that snapshot, not a prediction of later writes.

| Table | Rows | Classification |
|---|---:|---|
| people | 8 | All marked sample. One profile has subsequent revisions. |
| models | 4 | All marked sample and used as foreign-key targets. |
| shifts | 73 | 67 marked sample, including 64 seeded IDs. Six unflagged shifts refer to sample people and Models. Six sample shifts have later revisions. |
| events | 85 | 60 attributed to the seed, 11 to attendance rules, 14 to other actors. 77 reference marked sample shifts. |
| revenue_submissions | 2 | Both attached to sample profiles. One approved, one rejected. Both have evidence references and manual review history. |
| revenue_audit | 4 | Two submissions and two review actions. |
| correction_requests | 1 | A declined request on an unflagged shift. |
| imports | 1 | Import confirmation receipt; target shifts are not recorded as a reversible batch. |
| config, bootstrap, write_guard | 1 each | Preserve all three. The administrator identity is managed outside these tables. |

**Removed: 0 rows and 0 files.** Table definitions and migration history are intact. Two distinct evidence keys were identified from the audit records. Total bucket inventory is unknown. No notification table exists. Company analytics are derived from shift and submission records.

**Verified logical database backup:** restricted workspace file `/workspace/work/private-backups/ravelle-preproduction-20261202.sqlite`.

SHA-256: `53406041672a66fdd2b310c12cea81fa3dcd04779e65747e07702ca62d27fa93`

The backup was reconstructed using the deployed schema, reopened, compared column-for-column with every exported application row, and passed SQLite integrity and foreign-key checks. It excludes provider migration bookkeeping, invitation grants, runtime secrets and binary R2 objects. This workspace file is the only verified copy from this run. Transfer an encrypted copy to owner-controlled storage. No bucket backup, provider-native point-in-time snapshot, or unattended backup schedule was verified.

**Cleanup plan.** Hold writes and take a new backup immediately before any deletion. Classify the six unflagged shifts, the edited profile, the correction, import and reviewed receipts with the owner. Preserve any sample entity referenced by retained business data. Export and verify current and historical evidence before changing references. Review exact IDs, dependency counts and audit retention. Rehearse the same manifest on a restored copy. Under a maintenance window, remove approved audit/receipt and correction/event children first, then approved shifts and unreferenced sample parents in a transaction. Retain configuration, guards, identity and migration records. Recheck counts and foreign keys. Remove specifically approved R2 keys only after successful DB verification and reference checks. Never bulk-clear the bucket. The connected Sites database tool provides reads, not a provider-level transaction or bucket export; use an authorized operator for those steps.

## Findings and fixes

- Production no longer auto-seeds employees, Models and shifts on the first authenticated request. Only attendance defaults initialize when absent. Sample identity switching, sample-shift creation and the owner’s preview link require explicit demo mode in an isolated environment.
- Both JSON parsers now enforce byte limits during streaming, including requests without Content-Length. Employee revenue write attempts have an atomic per-employee limit of 30 per minute before expensive evidence processing. Migration 0003 adds one small counter row per active uploader. Format/size checks remain in force.
- Removed raw database/provider exception messages from application 5xx logs. Method, route family and status remain available for investigation. Added authenticated administrator readiness check for D1 schema and R2 read access.
- Replaced full-register rendering and fetching in the employee/admin revenue UI with 30-row server pages. The previous API shape remains available to existing callers. Attendance, analytics and exports still need load testing at actual expected scale.
- Browser QA found document-wide horizontal overflow in four views at tablet and phone widths. Anchored off-screen accessibility labels inside the scroll region and reran all 56 route/viewport combinations successfully.
- Initial npm audit reported six moderate findings, zero high/critical. Pinned the affected ExcelJS UUID dependency and the Drizzle loader’s transitive esbuild. Clean installation, migration generation/check, real exports and full tests validated compatibility. Final full and production-only audits reported zero known advisories. npm outdated still showed newer esbuild, jsdom and Lucide releases. No unrelated major upgrades were made.
- Build output, local databases, secret files and provider working directories are gitignored. The verified packaging command rebuilds generated output instead of relying on files checked into Git. Runtime configuration is documented without secrets.

## Test results

The final application suite passed all 26 tests. The browser matrix and native Worker restart drill ran separately.

| Area | Result | Evidence or boundary |
|---|---|---|
| Production build and migrations | PASSED | Clean npm install; bundled client and Worker; Drizzle metadata check; migration SQL applied in order to isolated D1; archive contents inspected. |
| Clean production bootstrap | PASSED | Empty workforce, persistent thresholds, working owner, real employee creation and assignment, disabled sample access. |
| Auth and permission enforcement | PASSED | Worker tests for anonymous, inactive, unknown, owner, registered employee, service identity and cross-employee access. Live anonymous checks on root, employee page and state endpoint returned 403 at the Site gate. |
| Real interactive login, logout, session expiry and account recovery | NOT TESTED | Isolated tests supplied gateway identity. A real administrator and independently invited employee still need to exercise the hosted identity provider. Password reset is provider-managed. |
| Employees, Models, shifts | PASSED | Create, edit, deactivate, persist relationships, calendar navigation, copy, conflict detection, delete, archive, validated spreadsheet import and replay protection. |
| Attendance and corrections | PASSED | Punch in/out, duplicates, grace and lateness, no-show recovery, early departure, overnight/DST handling, request approval and stale-write guards. |
| Revenue and evidence | PASSED | Eligible shift, USD, type/size checks, preview/download, ownership, storage rollback, duplicate prevention, denial with explanation, revision, approval lock, audit and reopening. |
| Persistence and totals | PASSED | New Worker instance reopened persisted D1 and R2; original evidence bytes, attachment headers and approved cents matched after restart. Daily/weekly/monthly, company/employee/Model, sampled submissions and approval-only totals verified. |
| Exports | PASSED | CSV and XLSX contents, selected filters and USD breakdowns; valid PDF generated. No manual presentation review of printed output. |
| Scale check | PASSED | Isolated 1,200-receipt register, bounded first/last pages, ownership and exact company total. Production concurrency, peak latency and a maximum-volume export are NOT TESTED. |
| Navigation and layout | PASSED | Headless Chromium exercised all nine admin and five employee destinations at 1440×950, 1280×800, 768×1024 and 390×844. Final checks found no empty route, app error alert, JS error, console warning/error or document-wide horizontal overflow. Physical devices and exhaustive pixel-level overlap are NOT TESTED. |
| Live data cleanup and full recovery | NOT TESTED | Production deletion is on hold; SQL logical restore passed. Native D1 disaster recovery, R2 bucket-wide backup/restore and real-account acceptance still outstanding. |

## Security and release decision

Prepared statements, scoped evidence queries, write-origin checks, server-assigned employee identity and D1 transactions are the security boundary. The service key grants privileged integration access and belongs only in server-side secret storage. Deploying the Worker directly behind a proxy that accepts caller-supplied identity headers would invalidate access control. Use the existing Sites gateway.

A source-pattern check found no common private-key or access-token signatures, and checks of both compiled client bundles found no server credential variable or identity-header markers. These targeted checks are not a full historical secret scan or independent penetration test. Upload checks verify structure and limits; the application does not provide antivirus scanning. Provider-level rate limits, broad traffic abuse handling, bucket usage alerts, backup automation and recovery times are unverified. A 24-hour live worker-log sample included a canceled state request and an unauthenticated 401. That sample is not an uptime measurement.

Before real employee use, complete the owner actions in the [operations guide](operations.md), verify backup custody and retention, approve the cleanup manifest and isolated rehearsal, validate actual private sign-in with two accounts, and perform the authorized release. No public deployment is needed to complete these checks.
