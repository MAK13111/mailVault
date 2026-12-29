# Auto Mail Reader server

MailVault archives IMAP mail read-only, extracts text from supported attachments, and serves the saved archive and resume analysis through Express. The backend uses JavaScript ES modules, MongoDB, and Mongoose.

## Backend layout

- `src/app.js` constructs the Express app. `src/server.js` connects to MongoDB, recovers queues, and starts the listener. The `npm start` launcher, maintenance and release scripts, and ESLint and Vitest configuration live in `src/scripts/`.
- `src/modules/` groups routes, validation, services, and models by feature. `src/config/`, `src/middlewares/`, and `src/utils/` contain shared code.
- `src/modules/brainer/` holds the Brainer implementation and its versioned prompts in `prompts.js`.
- `tests/` contains the original characterization and acceptance suite. `tests/contracts/` contains the Vitest and Supertest HTTP checks. [progress.md](../progress.md) records the migration and verification.

## Local setup

1. Use Node.js 26 to match CI. Run these commands from the `server/` directory.
2. Run `npm ci`. If `.env` is absent, copy `.env.example` to `.env` and fill in local values.
3. Set MONGODB_URI to an Atlas URI with a database name. Allow the computer's IP and grant the application user permission to read, write and create indexes in this database. TLS is enabled.
4. Set IMAP_HOST=imap.hostinger.com, IMAP_PORT=993, MAIL_USER and MAIL_PASSWORD locally. Use the full Hostinger mailbox address and its mailbox password. The status endpoint checks the configured IMAP login over TLS.
5. Run `npm start`. The server waits for MongoDB and indexes before listening. `HOST` defaults to `127.0.0.1` and `PORT` defaults to `5000`. `FRONTEND_ORIGIN` must match the browser origin exactly.

Storage paths resolve relative to server/. OCR_ENABLED and SYNC_SENT_ENABLED default to true.

To add a second mailbox, set `MAIL_USER_2` and `MAIL_PASSWORD_2` in `server/.env`. Set `IMAP_HOST_2` and `IMAP_PORT_2` for a different server, and `IMAP_SENT_FOLDER_2` if its Sent folder needs an explicit path. Restart the server and use the Mailbox selector to sync and browse each account. Startup fills the `source_mail` field on existing messages using their saved mailbox address or the primary address for unlinked records.

Open MailVault to create the single archive owner account on first use. After setup, signed-out visitors see the sign-in screen. Set `FRONTEND_ORIGIN` to the exact browser origin. For HTTPS deployments, serve the frontend and API on the same site so the browser can keep the session cookie. If a reverse proxy exposes the API under the frontend origin, set the frontend's `VITE_API_BASE_URL` to `/api`.

For `npm run smoke:local`, provide the test archive owner's email and password through the `SMOKE_APP_EMAIL` and `SMOKE_APP_PASSWORD` environment variables for the process running the smoke check.

## Pull request checks

Run `npm ci`, `npm run lint`, and `npm test`. `npm test` runs the Node characterization and integration suite followed by the Vitest HTTP contracts. Run `npm run test:contracts` for the fake-service HTTP checks on their own. CI also runs the loopback IMAP and native reader checks, the dedicated OCR acceptance test, the rollback test, and the dependency audit.

Tests use synthetic mail, fake AI responses, and disposable MongoDB on loopback. Allow the first MongoDB binary download, set `MONGOMS_DOWNLOAD_DIR` to a writable cache, or set `MONGOMS_SYSTEM_BINARY` to an installed `mongod` executable. From the project root, run `npm --prefix server test`.

## Check connection status

Request GET http://127.0.0.1:5000/api/status after startup. The server first checks reachability of the configured IMAP host and port, then pings MongoDB, then uses ImapFlow verifyOnly over TLS. It never selects a folder or saves login attempts. A blocked IMAP port also counts as offline.

Success returns HTTP 200 with {"connectionStatus":"connected"}. Errors use the TRD error envelope with OFFLINE or DB_UNAVAILABLE (503), WRONG_CREDENTIALS (401), CONNECTION_LIMIT (429) or INTERNAL (500). A missing ImapFlow installation produces INTERNAL at the login step.

Automated tests simulate IMAP server. After setup, check the endpoint with a real test mailbox. Keep credentials in .env only.

## M3 mail sync

Run npm run setup:mail with registry access to add ImapFlow, html-to-text and file-type. Retain the resulting package.json and package-lock.json changes. The simulated client tests run without these packages.

- POST /api/sync accepts {"from":"2026-12-21","to":"2026-12-23"} or {"from":null,"to":null} for All. Both dates are inclusive in Asia/Kolkata. Today uses the same date twice. This week starts on Monday.
- HTTP 202 returns a runId. Save it to resume a paused run later. A concurrent start returns HTTP 409.
- GET /api/sync/current returns the active or latest run and counts. Before the first run it returns idle with zero counts. Totals grow as each folder is searched. Processed includes already completed messages and failed attempts.
- POST /api/sync/:runId/resume restarts paused jobs using their saved date range. A newer run does not invalidate older paused IDs.

Inbox runs first. The server looks for a selectable folder with the server-reported `\Sent` flag. If it pauses with a list of folders, add the exact path to `server/.env`, restart, then resume the same run. Set IMAP_SENT_FOLDER to the exact listed path if the server has no such flag. Set SYNC_SENT_ENABLED=false to skip Sent. Connection-limit errors pause an active run. After a disconnect the server retries after 2, 8 and 30 seconds. On startup interrupted jobs become paused. Saved messages remain available even if later removed from the mailbox.

Messages remain pending until required attachments are stored. Rejections are final and do not fail the message.

## M4 attachment storage

All PDF, DOC and DOCX attachments are eligible. Other formats are ignored. Each unseen part streams through Storage/.tmp/ and is limited to 25 MiB (26,214,400 decoded bytes). Temporary copies let the server compare SHA-256 values across messages. The server cleans its abandoned .part files at startup.

The permanent path is Storage/file_<sha256>/file.<ext>. The adjacent metadata.json records fileId, the first message ID as mailId, and sha256. Original names stay in MongoDB and never form filesystem paths. Keep Storage on a private, writable local disk and back it up together with MongoDB.

Signature checks look for a PDF header, an OLE WordDocument stream or the Word entries inside a DOCX archive. The setup:mail command adds file-type for an additional format check. Signature checks do not guarantee that a document is readable. Extraction belongs to M5.

A rejected part has a downloadError. A failed transfer leaves its email eligible for the next matching sync. If a stored file is deleted, the next matching sync repairs it using the saved part ID. For DISK_FULL, free space and resume the paused run.

## M5 text extraction and OCR

Run npm run setup:extract once with npm registry access, then retain the package.json and package-lock.json changes. Restart the backend after installation. The setup command adds pdf-parse, mammoth, word-extractor, Tesseract.js and local English language data. One local child process per file isolates native reader failures from the API. PDF text extraction and page rendering use the same PDF.js version. OCR runs locally.

Run npm run test:readers after setup and include it in CI alongside npm test. This separate suite requires the real libraries and checks the DOCX and two-page mixed PDF fixtures in tests/fixtures. The regular suite uses simulated readers to exercise queue and page behavior with no network dependency.

One worker processes one unique stored file at a time. Sync can continue during extraction. Startup and database reconnection restore pending downloads that have finished saving and retry files whose reader was unavailable. Failed documents retain a reason. New attachments sharing a file ID reuse its result.

PDF pages with fewer than 100 trimmed characters use English OCR when enabled. Other pages retain their original text. Page order is preserved. Any OCR page sets the method to ocr, and confidence is the average of available OCR page scores. lowConfidence is true only below 50 percent. With OCR_ENABLED=false the reader keeps any native text and reports a failure for image-only PDFs.

## M6 saved mail and file API

All routes use the /api prefix. Lists return page, total and items, with the most recent received date first and 25 rows per page. Page numbers start at 1. Saved data and paused runs are scoped to IMAP_HOST, IMAP_PORT and MAIL_USER. Legacy accounts and their files are preserved. The active configuration opens only its own archive and paused runs. Reading saved data does not connect to IMAP server.

| Method | Path | Result |
| --- | --- | --- |
| GET | /emails?page=1&from=2026-12-01&to=2026-12-23 | Mail summaries. Omit both dates for all saved mail. |
| GET | /emails/:id | Plain bodyText, envelope fields, inReplyTo, message ID references and attachment records. Render bodyText as text. |
| GET | /attachments?page=1 | Attachment names, sender, date, download and extraction states and errors. |
| GET | /attachments/:id | Attachment details, text, method, confidence and lowConfidence. |
| GET | /files/:fileId | Stored bytes for a completed download. Legacy DOC is offered as a download. |
| POST | /attachments/:id/retry | Retry a failed download or enqueue a failed extraction. No request body required. |

Use an email or attachment id from the corresponding list. For file retrieval use fileId instead. A successful retry returns HTTP 202. Poll the attachment detail route for its final state. Retry only accepts failed items. A rejected file is final. Downloads verify the read-only folder and UID validity. If the IMAP server changed the folder identifiers, sync the original date range before retrying. Extraction retries reuse the local file and update all references to the same content.

Errors have the form {"error":{"code":"NOT_FOUND","message":"Record or file not found"}}. Codes are INVALID_INPUT (400), WRONG_CREDENTIALS (401), NOT_FOUND (404), SYNC_RUNNING (409), CONNECTION_LIMIT (429), OFFLINE or DB_UNAVAILABLE (503), and INTERNAL (500).

## Remove saved app data

Stop the backend and back up any data you want to keep. Run npm run cleanup from server/ in an interactive terminal. Check the displayed MongoDB database, storage root, record count and file count. Press Enter to cancel. Typing the exact confirmation phrase deletes records for all accounts in the five application collections in the configured database, including Atlas if configured. It removes recognized stored documents, metadata and temporary downloads under STORAGE_PATH. It preserves unrelated files, .env, collection indexes and the IMAP server mailbox.

This operation is irreversible and spans disk and MongoDB. If interrupted, resolve the underlying problem and rerun the command to remove remaining app data. No HTTP deletion route is exposed.

## M7 acceptance and performance

Run `npm run test:acceptance` for API scenarios with simulated mail and disposable MongoDB, including disconnecting after 40 of 100 messages. Run `npm run test:acceptance:real` for the separate OCR case through the native worker and attachment API. `npm run test:imap` checks read-only behavior against a synthetic loopback server, and `npm run test:readers` checks the native document libraries directly.

The performance run imports 100 attachment-free messages after Today, then checks 20 requests per list with 126 messages, 26 attachment references and 25 rows per response. The limits are 60 messages per minute, every sampled list under 500 ms and one scanned page under 15 seconds. These measurements include local API work. IMAP server and Atlas latency must be measured separately on the deployment computer.

For the live check use a dedicated IMAP server test mailbox and a separate database and storage path. Choose a quiet date containing a read and an unread message and a supported document visible on the first attachment page. Close other clients during the check. With the configured server running, run npm run smoke:local -- YYYY-MM-DD --test-mailbox in another terminal, replacing the date. This checks status, snapshots flags, starts a read-only sync, compares flags and verifies saved lists, attachment details and raw file length. It writes to the configured app database and storage. Never provide real credentials to CI.

## M8 GitHub Actions and manual release

The Mail reader workflow checks pull requests, main/master pushes, v-prefixed tags and manual runs. It uses no application secrets. The runner installs locked packages, resolves any deferred mail and reader packages with the pinned setup commands and repeats npm ci. Keep the completed lockfile and package.json together in source control after the first network-enabled setup. Until then, transitive versions may vary between runs. Each release includes the exact lockfile from its own verified job.

Require the Backend verification check in the default branch ruleset. Verify the rule using a disposable PR with a deliberately failing assertion, then remove that assertion and rerun the same PR. Record both run links in [progress.md](../progress.md). The workflow also runs frontend verification when its client files are present.

### Deploy on the local computer

1. Choose a reviewed passing commit. Run a v-prefixed tag build on that commit. Verify the workflow status and commit SHA and download the mail-reader artifact with that SHA. PR builds do not upload a release.
2. Stop the old server and all writers. Record the previous release SHA and keep its directory. Create an Atlas snapshot or approved database backup and record its database and timestamp. If backup is unavailable, postpone production deployment. Copy the entire Storage directory, including metadata, into a private backup outside the repository. Compare file counts and hashes with the source before continuing. Keep database and storage backups paired.
3. Extract the artifact to a new directory. Review release.json and compare the revision with the successful tag run. Install Node 26 and run npm ci --omit=dev there. This artifact contains the resolved production lockfile. Do not run the development setup commands inside a release.
4. Configure a private .env in the new directory. Set STORAGE_PATH to the existing absolute storage directory so upgrades preserve downloads. Run npm run preflight to check package hashes, settings, storage access and required modules without logging secrets. It does not authenticate to the mailbox or Atlas.
5. Run npm start. First verify the test-mailbox smoke check above using isolated settings. Stop the server, switch to the intended local settings, repeat preflight, restart and check GET /api/status, GET /api/emails and GET /api/attachments. Record the release SHA, smoke result and backup locations privately.

### Roll back

Stop the new server. Return to the previous verified release and its locked dependencies. Keep the current Storage directory and database if compatible. If data is damaged or a schema change requires recovery, preserve the failed state separately, restore the paired snapshot to a fresh database and the matching Storage backup to a new directory, then point the previous release at those paths. Verify settings, start the server and compare message counts and selected file hashes before resuming sync. Do not run cleanup during rollback.

npm run test:rollback rehearses a data restore using a stopped disposable MongoDB process and temporary storage. It changes a record, removes a synthetic PDF, restores both to separate paths and checks the API. It does not exercise an Atlas backup or a historical release binary. Never copy a live database directory.

## F0 MailVault API checks

Run `npm run test:ui-api` from server/ for the isolated integration checks. They start a temporary MongoDB instance and use synthetic mail and temporary storage. No IMAP server credentials are needed. For a local server with a configured account, these read-only URLs let you inspect the responses.

- GET /api/emails?folder=Inbox&q=report returns the filtered page, folderCounts, nullable wasUnread and fileCounts by extension. Add paired from and to dates for a smaller range.
- GET /api/emails/:id returns the plain body, identity fields, processingStatus and attachments.
- GET /api/attachments/:id includes storagePath relative to Storage, sha256 and the number of distinct referring emails.
- GET /api/sync/paused lists all paused runs with combined folder progress.
- GET /api/stats includes totals, seven Kolkata calendar days and needsAttention. Each actionable row supplies retry.path and retry.body for a POST. A mail failure retries its received day. A single download causing a mail failure appears once with its reason. Independent document retries use the attachment route. Rejected files are excluded.

## Phase 2 header backfill

Keep AI_ENABLED=false. From the repository root, run:

```powershell
npm --prefix server run backfill:headers
```

This command uses the configured mailbox and archive. It reads only four selected headers over read-only IMAP and reports how many missing header sets it saved, how many messages it could not find, and how many of the saved sets indicate bulk mail. An interrupted run keeps saved headers and skips them on rerun. The command does not call an AI model. A bulk flag alone never disqualifies a message with a supported document.

The server removes raw AI responses older than 30 days on startup and daily. It retains validated output and request metadata. The confirmed full cleanup command includes AI request records.

## Departments API

When the collection is empty, server startup seeds Robotics & Automation, Full Stack MERN and Software Developer. GET /api/departments returns an items array that includes active and inactive departments. POST /api/departments accepts name, description, requiredSkills and isActive, with name required. PATCH /api/departments/:id accepts the same fields for a partial update. Set isActive to false to deactivate a department. Duplicate names return 409 and invalid inputs return 400.

## Brainer (M10)

Keep AI_ENABLED=false during development and until the owner enables the 20-mail trial. OPENROUTER_API_KEY is a private server-only setting. AI_DAILY_LIMIT defaults to 1000 and can be set lower. OpenRouter may enforce a lower account limit.

An enabled Brainer refreshes eligible free models at startup and every six hours. A qualifying unique attachment gets one analysis request in the normal success path. Provider errors can trigger fallback attempts. The request contains that attachment?s masked text and department context. Duplicate copies reuse the completed result.

Run node --test tests/brainer.test.js from server/ for the fake OpenRouter cases. The MongoDB integration suite also tests saving a fake response and reusing its validated output after raw response removal.

## Phase 2 analysis APIs (M13)

All lists and edits use the configured mailbox. Both lists return { page, total, items }, with 25 items per page. Candidate links are visible only through received mail in that account whose saved category is resume.

| Method and route | Query or body |
| --- | --- |
| GET /api/categorized | category (all or a saved category), needsReview (true or false), q (literal subject, sender or Message-ID), page |
| GET /api/candidates | department (all, unassigned or department ID), priority, workMode, skill, minScore (1?100), sort (rating or recent), page |
| POST /api/candidates/rank | { "role": "PLC commissioning with practical site experience" } |
| PATCH /api/emails/:id/category | { "category": "resume" } or another valid category |
| PATCH /api/candidates/:id | { "departmentId": null } to clear, an active department ID to assign, or { "isViewed": true } |
| GET /api/ai/status | Returns enabled, pending, done, failed, usedToday, dailyLimit and pauseReason |
| POST /api/ai/retry | Empty body. Returns { retried }. The queue still respects AI enablement and backlog approval. |

GET /api/stats retains the Phase 1 fields and adds analysis with categoryCounts, perDay, byDepartment, priorityCounts, unviewedViewFirst, needsReview, failed and ai. The category trend uses the last seven Kolkata dates. AI request usage resets at UTC midnight. Resume-processing counts cover received mail in the previous calendar month.

Use npm run test:integration from server/ for these APIs and the database-backed queue scenarios. The acceptance tests use fake AI and synthetic records. Keep AI_ENABLED=false and AI_BACKFILL_APPROVED=false until the separately approved live steps.

## Attachment-first resume analysis

Set AI_ENABLED=true and AI_BACKFILL_APPROVED=true only when ready to run the previous calendar month in Kolkata. Keep OPENROUTER_API_KEY private. Add RESUME_INDUSTRIES for company-specific industry context. Without it, Brainer uses the active department descriptions. The queue screens extracted attachments locally before sending masked resume text. Model output includes evidence and AI scores from 1 to 100 for each section and overall.

Use GET /api/candidates with skill, minScore, from, and to filters. The optional from and to values are inclusive Kolkata dates in YYYY-MM-DD. Categories accept resume and others. Joining labels in older records are returned as others.

POST /api/ai/score-resumes queues the current calendar month and the preceding calendar month in Kolkata. Priority is Low below 50, Worth a look from 50 to 69, and View first at 70 and above. The Dashboard displays the saved period and refreshes while scoring runs. Send a role string in POST /api/candidates/rank to rank saved profiles from the same two-month scope.

Run npm --prefix server run ai:reset-legacy to preview the old AI data reset. With both AI flags false, add -- --confirm to apply it. The reset removes old generated results and request history while retaining manual category and department corrections, archived mail, attachment files, and extracted text.

The database stores document status and its successful request ID in resume_documents. Candidates store the overall score and five section scores in resumeProfile. The mail_analysis, ai_requests, candidates, departments and resume_documents collections all serve active paths.

To preview removal of retired AI fields and the old rating index, run npm --prefix server run ai:reset-legacy -- --prune-fields. Add --confirm to apply it with both AI flags off. This mode preserves saved profiles, mail documents, attachments, and extracted text.
