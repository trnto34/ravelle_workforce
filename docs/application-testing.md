# Application testing and stabilisation

**Phase 1 status — TESTING IN PROGRESS.** Isolated business workflows passed. Provider-managed sign-in, sign-out, invalid credentials, session expiry and recovery still need an end-to-end run with separately invited test accounts on a non-production Site. Railway preparation follows Phase 1 acceptance.

## Reset and scope

The reset starts from the existing draft PR #1, commit `f15fe6c`. Main's revenue analytics and administrator decisions, and the earlier PR's build, migrations, demo-mode controls, dependencies and layout changes all predate the superseded phases. On workforce-testing, ordinary reverts of `f7c2737`, `18b4048` and `0c7f865` produced checkpoint `f36a6a9`. Its tracked tree exactly matches the baseline (tree `99fdfd0a6751c472e942fdb4cbbf40ca575092d2`). The old phase branches preserve the historical reports and owner classification. The reset and tests used Git and synthetic local fixtures only.

## Results and defects

- Baseline build, migration metadata check and application suite passed 26/26. Four additional fault checks failed on that exact baseline. Commit `595daa7` reused the previously tested source and test changes for those failures in a separate stabilisation step.
- Incomplete migration 0003 previously passed readiness. Readiness now checks all required tables and the evidence binding. Malformed schedule rows previously interrupted import review, and lookup failures could appear as row errors. Validation now reports the affected row and stops partial confirmation.
- A delayed upload attempt could reset a newer counter window. The reservation now advances monotonically. A lost database commit response followed by a revision could delete the first screenshot while its audit reference persisted. Cleanup now requires a confirmed constraint rollback. The regression test verifies both the original bytes and the replacement.
- A separate refresh test failed when the identity gateway returned an HTML 403. The frontend lost the status and retained the old private workspace. It now preserves the HTTP status, clears denied sessions on state refresh and ignores stale successes from before the denial. A transient 503 has a tested retry path.
- Final package build, archive creation, migration metadata check and application suite passed **34/34**, zero failed or skipped. During development one autumn DST test had an extra factor of 60 in its expected milliseconds. The runtime returned the correct nine hours. The assertion was corrected and rerun.
- Chromium passed **56/56** combinations of 14 routes and four viewport sizes (1440×950, 1280×800, 768×1024, 390×844). The expanded run also exercised real directory form writes and downloads. The route checks assert page content, headings, alerts, console and request failures, broken rendered images, horizontal overflow and mobile navigation.
- Native local Worker, D1 and R2 emulation passed fresh setup and persistent upgrade/rollback using the GitHub main artifact. Receipt identity, screenshot bytes and approved cents survived. SQLite integrity passed and foreign-key checks returned zero violations. Simultaneous receipt submissions and simultaneous clock-outs each produced one success and one conflict.
- Node coverage for nine backend source modules was **99.23% lines, 89.37% branches and 98.98% functions**. These figures exclude frontend JSX, the bundled Worker entry and the hosted identity provider. The npm audit returned zero known advisories. Targeted scans found no server credential-variable or gateway identity markers in either compiled client bundle.

## Feature inventory and evidence

| Area and screens | Exercised behaviour |
|---|---|
| Access and sessions | Anonymous, unregistered, inactive, owner, employee, demo and scoped integration identities. Employee record scoping, private evidence, role-specific navigation, sign-in/sign-out links, simulated gateway denial, denied refresh and retry. |
| Admin Overview | Empty metrics, scheduled and upcoming shifts, grace boundary, lateness, no-show, late recovery, working and completed counts, trend hours, dashboard refresh and drill-down. |
| Employees and Models | Create, rename, deactivate, required field errors, duplicate identifiers, search, empty results, archive filtering and stable historical employee/Model associations. |
| Schedule and My schedule | Create, edit, reassign, copy, cancel, overlap rejection, day/week/month views and period controls, early/overnight shifts, both Sarajevo DST transitions. CSV/XLSX parsing, validation, import preview, duplicate rows, row exclusion, atomic confirmation and replay protection. |
| Attendance, My workspace and My attendance | Clock-in window, early/on-time/late arrivals, five-minute grace, thirty-minute no-show, recovery after absence, duplicate punches, actual hours, early departure, historical records and administrator corrections. |
| Requests and My requests | Employee submission and own-history reads, duplicate prevention, review privacy, administrator approval and decline, stale revision checks, persisted audit outcomes. |
| Revenue Submissions and My Revenue | Shift eligibility, USD input, screenshot and note handling, PNG/JPEG structure and size, private retrieval/download and replacement. Pending, approved, rejected, revision, required rejection reason, approval lock, reopening, correction and audit history. Register tested with 1,200 synthetic receipts. |
| Revenue Analytics | Approval-only official cents, status filters, company/employee/Model attribution, date groups, chart interval selectors, comparisons and sample-account receipts. CSV/XLSX contents checked against known amounts. PDF text extracted independently and matched to synthetic USD amount, employee and date. Browser downloads exercised for all three formats. |
| Settings and shared interface | Attendance rule validation and persistence, drawer, dialogs, focus-related navigation, sorting, filters, form validation, server failures, empty states, exports and responsive layouts. |

## Repeat the checks

Use the repository root with Node 24. Run `npm ci`, then `npm run package:site` and `npm audit`. The package command builds and runs the application suite. The browser/emulator runner reads the GitHub baseline artifact from Git history and stores temporary synthetic data locally. It requires Chromium, Miniflare and Playwright Core. With these two test packages installed in a separate directory, run:

```sh
npm install --prefix ../ravelle-qa-tools miniflare@4.20260730.0 playwright-core@1.65.2
RAVELLE_QA_TOOLS=../ravelle-qa-tools CHROMIUM_BIN=/usr/bin/chromium node scripts/qa-workforce.mjs
```

## Open acceptance items

The remaining identity run needs a private non-production endpoint with the actual Sites gateway, an invited administrator and independently invited employee accounts. Exercise login, reload, invalid credentials, expiry, logout, recovery, and the protected views after each transition. This test only needs an isolated identity environment. Physical devices, screen-reader usability, visual chart/PDF presentation, exhaustive interactions in every state, production-scale concurrency and an independent security assessment remain unverified. Prepared SQL parameters, server-side ownership checks and React text rendering were reviewed. Automated denials and a clean dependency audit cover only the tested paths.
