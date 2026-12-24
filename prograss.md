# Auto Mail Reader progress

**Frontend · F1 verified locally · F0 verified locally · F5 verified locally · external checks pending**

Follow [AGENTS.md](AGENTS.md) in order. Use [SPEC.md](SPEC.md) for acceptance, [TRD.md](TRD.md) for implementation and [PRD.md](PRD.md) for user-facing behavior. Keep Gmail read-only throughout.

Run each milestone's tests before moving on. Check items only after verification and record evidence below. Unchecked items may already have code in the scaffold.

## Decisions to confirm

- [x] Use server/ for backend work as confirmed by the user. Leave client/ untouched.
- [x] GitHub Actions and a manual local release confirmed. Use version tags for release artifacts.
- [x] Follow SPEC for rejected initial login. Report the error without persisting account or job records.
- [x] Confirmed inclusive dates, Inbox then Sent, completed skips counted, idle zeros and new runs allowed while paused.
- [x] Process all supported documents, ignore unrelated formats, record rejections and allow temporary downloads for deduplication.
- [x] Confirmed per-page OCR, method ocr for mixed files, low confidence below 50%.
- [x] Provide a local cleanup command with explicit confirmation. Keep deletion out of the API.

## M1 — Backend setup and database

- [x] Inventory the existing scaffold and reuse working pieces in the confirmed directory.
- [x] Configure plain JavaScript, Node LTS, Express, pinned versions and a lockfile.
- [x] Document TRD §9.3 settings and both feature flags in .env.example.
- [x] Verify Git ignores .env, Storage and temporary downloads.
- [ ] Bind to loopback, restrict CORS to the frontend origin and connect to Atlas over TLS.
- [x] Define the five collections, statuses and indexes in TRD §5.
- [x] Configure lint, unit and integration commands.
- [ ] Connect the commands to the existing pull request pipeline when its location is confirmed.
- [x] Test clean install, missing configuration and database outage.
- [ ] Verify startup against the configured Atlas database.
- [x] Test schema validation, duplicate key rejection and shared attachment file IDs.

## M2 — Internet and Gmail checks

- [x] Probe Gmail IMAP reachability before attempting login.
- [ ] Verify Gmail over IMAP with TLS. Keep secrets out of logs and responses.
- [x] Implement GET /api/status and a reusable checkConnection function.
- [x] Call checkConnection from the M3 sync entry point.
- [x] Test connected, offline without login, rejected credentials without retry or writes, and unavailable database.

## M3 — Mail sync and resume

- [x] Implement POST /api/sync, GET /api/sync/current and POST /api/sync/:runId/resume.
- [x] Allow one active run. Group Inbox and optional Sent jobs under one run ID.
- [x] Open folders read-only and fetch without changing flags.
- [x] Search one extra day each side, then filter by Asia/Kolkata received time. Support null dates for All.
- [x] Process oldest first in batches of 50. Save each mail immediately as pending.
- [x] Skip done identities by account, folder, UID validity and UID. Never use the highest UID as a cutoff.
- [x] On UID validity changes, match by message ID or fall back to sender, subject and received time.
- [x] Track totals, processed and failed counts. Continue after individual mail errors.
- [x] Retry after 2, 8 and 30 seconds and pause on exhausted retries, Gmail limits or restart.
- [ ] Verify mid-sync Atlas loss and live Gmail flags after setup.
- [x] Resume by searching the original range and retrying unfinished work.
- [x] Test date boundaries, Monday, All, concurrent starts and disabled Sent sync.
- [x] Test UID reset, missing message ID, deleted Gmail mail, retry timing and restart recovery with fake IMAP.

## M4 — Attachment storage and deduplication

- [x] Identify attachments by email ID and part ID. Handle multiple attachments per mail.
- [x] Stream to Storage/.tmp/, calculate SHA-256 and validate signature and the 25 MB limit.
- [x] Reject invalid files with a reason. Skip retries for rejections and allow the mail to complete.
- [x] Reuse matching content or create Storage/file_<id>/file.<ext> and metadata.json with file ID, first message ID and hash.
- [x] Mark mail done only after required downloads succeed. Preserve failed downloads for retry.
- [x] Clear temporary files on restart, pause on full disk and repair missing files on the next matching sync.
- [x] Test known hashes, duplicate content under different names and different content under one name.
- [x] Test fake extensions, unsafe names, exact size limit, oversized files, partial downloads, disk full and missing files.
- [ ] After setup, verify real Gmail attachments and the additional file-type check.

## M5 — Text extraction and OCR

- [x] Queue each unique file once. Process one at a time while mail sync continues.
- [x] Rebuild the in-memory queue from eligible not_extracted records on restart.
- [ ] Extract native PDF, DOC and DOCX text.
- [ ] Apply the 100-character PDF rule and English OCR when enabled.
- [x] Save method, text, character count, confidence where applicable and extraction time.
- [x] Share results and failure reasons across attachments referencing the same file.
- [x] Test simulated readers for native formats, mixed PDFs, 99/100 characters, disabled OCR and confidence below 50%.
- [ ] Verify installed readers with real DOC, DOCX, native and scanned PDF documents.
- [x] Test queue recovery, shared errors, missing reader recovery and one extraction per shared file.
- [ ] Verify actual encrypted and corrupt documents after package installation.

## M6 — Complete the API

- [x] Implement GET /api/emails and GET /api/emails/:id with dates, plain text and attachment references.
- [x] Implement GET /api/attachments and GET /api/attachments/:id with newest-first listing, status, errors and extracted text.
- [x] Implement GET /api/files/:fileId with validated IDs and safe paths.
- [x] Implement POST /api/attachments/:id/retry for failed downloads and extraction.
- [x] Verify the agreed local cleanup procedure against disposable data only.
- [x] Test all 10 routes, 25-row pagination, invalid dates, IDs and pages, absent files, path traversal and retries.
- [x] Test the JSON error envelope and every TRD §6.2 code across HTTP 400, 401, 404, 409, 429, 503 and 500.

## M7 — API acceptance and performance

Run through the API with an isolated test database, fake IMAP server and disposable storage.

- [x] AC1 — Repeat an unchanged range. Verify no duplicate mail, attachments, extracted content or files.
- [x] AC2 — Run Today followed by All. Verify every older message is included exactly once per folder identity.
- [x] AC3 — Disconnect after 40 of 100 messages, exhaust retries, resume and verify exactly 100 saved messages.
- [x] AC4 — Use two fixture messages with identical file content. Verify two attachment records, one file and one extraction.
- [ ] AC5 — Retrieve expected text from a scanned PDF and verify the OCR method.
- [x] AC6 — Compare read and unread flags before and after sync. Both remain unchanged.
- [x] AC7 — Reject an invalid password with a clear error and verify zero writes.
- [ ] Manually check real Gmail login, date filters, attachment retrieval and flags outside CI using a test mailbox.
- [x] Measure local 25-row list responses and attachment-free sync throughput. See verification log.
- [ ] Run the real-reader API suite and measure OCR under 15 seconds per scanned page.

## M8 — CI/CD and release readiness

### Pull requests

- [x] Configure .github/workflows/backend.yml with mandatory real-reader, IMAP and rollback checks, audit, and tagged release packaging.
- [ ] Verify npm ci, lint, unit tests, integration tests including M7 and dependency audit run on every pull request.
- [x] Use synthetic mail and isolated resources. Keep real Gmail credentials, production data and downloaded mail out of CI logs and artifacts.
- [x] Preserve the frontend build requirement for the full application pipeline. Defer frontend work until authorized.
- [ ] Verify a failing test blocks merge and a clean run passes. Record both run links.

### Local deployment

- [x] Document setup, environment variables, start and test commands, resume, retry, backup and recovery in README.
- [ ] Verify the release uses a passing revision. Back up Atlas and Storage before deployment.
- [ ] Install locked dependencies on the target computer and verify local configuration without exposing secrets.
- [ ] Smoke-test startup, status, list routes and a read-only sync using the test mailbox.
- [x] Rehearse restoring a disposable MongoDB snapshot and Storage to fresh paths. Verify records and file bytes via API.
- [ ] Verify rollback with a previous release and a real Atlas backup when available.
- [x] Report failed or untested checks separately from passing results.

## MailVault UI checkpoints

Work in server/ for F0 and client/ for F1 through F5. Use API data only. After each checkpoint, report test results and manual checks, then wait for the user's approval.

### F0 — Backend support and contracts

- [x] Document approved behavior in SPEC.md, TRD.md and UI.md.
- [x] Capture original unread state without refetching older mail.
- [x] Filter by folder, dates and literal search. Return tab counts and files by type.
- [x] Verify mail detail and add relative paths, hashes and distinct mail counts to file details.
- [x] List paused sync runs grouped by run ID.
- [x] Add stats, weekly activity, unique-file breakdown and deduplicated mail and file retries.
- [x] Run API tests, lint and regressions. Provide manual checks.

### F1 — Theme, top bar and routes

- [x] Configure React, Vite, plain JavaScript and Tailwind in client/ and verify the production build locally.
- [x] Bundle Inter, JetBrains Mono and Lucide icons locally. Define light and dark tokens in one theme file and persist the choice.
- [x] Build MailVault navigation, read-only badge and live connection state.
- [x] Verify all four routes, keyboard navigation and theme persistence.
- [ ] Bundle Newsreader when available. Headings use Georgia or the browser serif fallback meanwhile.
- [ ] Confirm hosted GitHub Actions and live Gmail status after setup.

Local verification on 2026-12-23 passed with an offline clean install, six status tests, Vite production build and Playwright in Chrome. Browser coverage includes four routes, keyboard navigation, saved theme, widths from 320 to 1280 pixels and retries with simulated status responses. Page content follows in F2 through F5.

### F2 — Attachments and file viewer

- [x] Build 25-row pages with File, From, Received and Status.
- [x] Preserve the list page on Back and restrict the quick switch to that page.
- [x] Show storage path, SHA-256, mail count and extraction details.
- [x] Provide browser PDF and basic DOCX previews, provide DOC download, copy text and warn below 50% OCR confidence.
- [x] Test retry actions and unavailable previews.
- [ ] Verify full docx-preview formatting after npm access is restored, real stored files and hosted CI.

Local F2 checks on 2026-12-23 passed with eight unit tests, a production build and Chrome tests using simulated API responses. The checks cover pagination, switching, copy, OCR warnings, failure actions, DOC download availability, PDF frame creation and basic DOCX rendering. See client/README.md for setup.

### F3 — All mails and sync

- [x] Share inclusive date selection between the list and Start sync.
- [x] Show live progress, failed counts and one Resume sync strip per paused run.
- [x] Implement folder tabs, filtered counts, literal search, pagination and unread state.
- [x] Show plain text, identifiers, status, file counts and attachment links in the detail panel.
- [x] Verify paused and concurrent sync behavior.

F3 local verification passed with 12 unit tests, Vite production build and Chrome browser tests using simulated API responses. Covered date boundaries, literal search, filtered counts, pagination, missing unread flags, plain text, attachment links, sync request payloads, progress, two paused runs, resume, 409 conflicts and offline access. The table shows received time in IST because the list API supplies receivedAt. Real Gmail, MongoDB and hosted CI verification remain pending for this screen.

### F4 — Dashboard

- [x] Render account, four metrics, seven-day chart and extraction breakdown.
- [x] Show actionable failures once and dispatch mail-date sync or attachment retry as appropriate.
- [x] Refresh after retries and verify dashboard navigation and totals.

F4 passed 16 frontend unit tests, the Vite production build and Chrome checks with simulated API data. Verified account and totals, zero-day chart values, unique file percentages, merged mail failures, bodyless attachment retries, mail-date sync, error recovery, refresh after completion, navigation and an empty archive. Reviewed the dashboard at 1280px. Live Gmail, real archive data and hosted CI remain unverified.

### F5 — States and visual checks

- [x] Add loading skeletons, empty next steps, errors with Retry, offline and wrong-credentials banners.
- [x] Check dark mode, contrast, keyboard access, responsive layout and long values.
- [x] Compare all three reference screenshots at 1280px and verify the attachments list.
- [x] Run browser tests, lint and production build. Record remaining gaps.

F5 local verification passed on 2026-12-23. The client lint, 16 unit tests, production build and full Chrome suite passed. Reviewed Dashboard, All mails and the viewer against the supplied 1280px screenshots and checked the attachment list. Browser tests use simulated API responses, a valid sample PDF and a DOCX fixture. They cover connection banners, loading and empty states, keyboard navigation, both themes, contrast for eight theme pairs, and long filenames and text at 320px.

External checks remain open. npm registry access denied the Newsreader and docx-preview lookups. Headings use a serif fallback and DOCX uses the tested basic preview locally. Full DOCX rendering, live Gmail and MongoDB archive checks, and hosted GitHub Actions require the configured environment.

## Verification log

| Milestone | Date | Command or run link | Result and limitations |
| --- | --- | --- | --- |
| M1 | 2026-12-23 | npm ci --offline | Passed with a temporary local npm cache. 194 packages installed. |
| M1 | 2026-12-23 | npm run lint and npm run test:unit | Lint passed. All 5 tests passed, including the index definitions and database outage. |
| M1 | 2026-12-23 | npm run test:integration | Passed using MONGOMS_SYSTEM_BINARY with cached MongoDB 8.3.16 after direct download failed. All 6 tests passed with npm test. |
| M1 | 2026-12-23 | npm audit | Blocked by unavailable npm advisory endpoint. |
| M2 | 2026-12-23 | npm run lint and npm test | Passed. 17 unit and 2 integration tests. Simulated Gmail responses and real disposable MongoDB. Rejected login saved nothing. |
| M2 | 2026-12-23 | npm run setup:mail | Registry access denied. ImapFlow installation, lockfile update and live Gmail login pending. |
| M3 | 2026-12-23 | npm run lint and npm test | Lint and 22 tests passed using disposable MongoDB and simulated IMAP client. Disconnected after 40, ran Today and resumed All to 100 unique messages. Live IMAP and HTML conversion deferred until dependency installation. |
| M4 | 2026-12-23 | npm run lint and npm test | Lint passed. 25/25 tests passed, including storage, deduplication, rejection, repair and simulated disk-full recovery. Disposable MongoDB instances run serially following concurrent startup timeouts. Live Gmail and file-type pending. |
| M5 | 2026-12-23 | npm run lint and npm test | Lint passed and 29/29 tests passed. Simulated readers and disposable MongoDB. |
| M5 | 2026-12-23 | npm run setup:extract and npm run test:readers | Registry denied access. Both real-reader checks failed before parsing due to unavailable packages. |
| M6 | 2026-12-23 | npm run lint and npm test | Passed 30/30 tests. Covered all ten routes, TRD errors, file access, retries, isolation and cleanup. Disposable MongoDB and files, simulated Gmail and readers. No user data removed. |
| M7 | 2026-12-23 | npm run lint and npm test | Lint passed. 38 passed, 0 failed, 1 skipped (AC5). Simulated Gmail and reader, disposable MongoDB 8.3.16. AC3 covered in sync.test.js. |
| M7 | 2026-12-23 | Full run, Node 26.13.0, Celeron 7305, 5 logical CPUs, 8 GiB | 100 new messages without attachments at 699.4/min. 126 messages, 26 attachments, 20 requests per list with 25 rows. Email p95/max 109.5/129.2 ms. Attachment p95/max 118.2/214.6 ms. Local measurements only. |
| M8 | 2026-12-23 | npm ci --offline and workflow YAML parse | Clean install passed for 194 locked packages in isolation. Parsed all 16 workflow steps. No hosted execution or branch protection verified. |
| M8 | 2026-12-23 | npm run test:rollback | Fixed intermittent missing record by flushing before snapshot and checking records across restore. Passed within full suite and on a separate repeat. |
| M7/M8 | 2026-12-23 | External checks | npm registry and audit blocked. Real OCR, ImapFlow protocol test and complete release lockfile pending. Blank Gmail and Atlas settings prevented live preflight and smoke testing. No Git repository, hosted runs, production backup, deployment or previous release available. |
| F0 | 2026-12-23 | npm run lint, npm run test:ui-api and npm test | Lint passed. Four focused results passed. Full suite 42 passed, 0 failed, 1 skipped (real OCR). Simulated Gmail and isolated MongoDB. See server/README.md for manual API checks. |

## Hostinger IMAP migration

The local configuration uses imap.hostinger.com on port 993 with TLS and the mailbox password. Sent discovery uses the server flag or the validated IMAP_SENT_FOLDER setting. Runs keep their resolved folder paths, connection limits pause active runs, and archived accounts and runs are scoped to their endpoint and address. Mail details expose In-Reply-To and ordered References. Existing saved data was preserved.

Backend lint and 30 unit tests passed. Frontend lint, 16 unit tests, production build and Chrome checks passed. The isolated sync test covers repeated connection limits, read-only folder access, resuming the saved path and rejection of a resume under a different endpoint. The MongoDB integration tests could not start because the binary download was denied. Live Hostinger login is unverified because local mailbox credentials are empty and npm denied access to ImapFlow.

## Windows PDF extraction fix

Native PDF parsing crashed the Node worker process on Windows. The OCR renderer also loaded a different PDF.js version from the text parser. Extraction now runs in a separate Node process, and pdf-parse handles both text and page rendering. The actual DOCX and mixed PDF fixtures passed, along with backend lint and 30 unit tests. Archive processing requires a backend restart.

## Phase 2 backend in server/

- [ ] Add Phase 2 collections, indexes and the departments API.
- [ ] Save all four bulk headers on sync. Backfill existing mail with read-only header-only IMAP fetches and record recovered, not found and bulk totals.
- [ ] Remove only expired ai_requests.rawResponse on startup and daily. Preserve validated output and metadata, and include whole records in full cleanup.
- [ ] Implement Brainer with versioned prompts and fake-API tests. Keep AI disabled.
- [ ] Implement the analysis queue and category rules. Wait for the legacy header check before classification.
- [ ] Support multiple people per source and deduplicate repeated copies. Apply department rules and scoring.
- [ ] Complete the remaining backend APIs and run Phase 1 and Phase 2 tests.
- [ ] Run exactly 20 mails after the owner enables AI, then wait for review.
- [ ] Process the rest of the backlog only after approval.

The database diagram is image/PHASE2/database.png. Both phases use server/. This checklist covers backend work.
