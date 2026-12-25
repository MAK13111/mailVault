# Backend restructure progress

**Status:** Step 2 complete on `refactor/backend-feature-modules`. The feature moves, ESM conversion, request validators, full backend suite, and release checks passed.

Read this file first when starting a new session. After each implementation task, record its status, commit, test command and result, and any decisions or blockers. Mark an implementation task complete only after its checks pass.

## Current structure and features

- `server/src/scripts/server.js` re-exports the Express factory from `src/app.js` and invokes `src/server.js` when run directly. Startup connects to MongoDB, seeds departments, recovers paused sync and extraction work, loads Brainer, and listens on the configured host.
- `server/routes/`, `controllers/`, `middleware/`, `models/`, and `utils/` are organized by technical layer. The main features are connection status, read-only Inbox and Sent sync, mail browsing, attachment download and deduplication, extraction and OCR, dashboard stats, departments, categorization, resume scoring, and candidate ranking.
- MongoDB collections are `mail_accounts`, `sync_jobs`, `emails`, `attachments`, `extracted_contents`, `departments`, `mail_analysis`, `candidates`, `resume_documents`, and `ai_requests`. Attachment bytes and metadata live under `Storage/`. Jobs recover from MongoDB on restart. The React client uses the existing `/api` prefix.
- `server/tests/` uses Node's test runner, fake IMAP and AI responses, synthetic fixtures, and disposable MongoDB where needed. `server/src/scripts/` contains the launcher, tool configuration, and release, preflight, cleanup, legacy AI reset, header backfill, and mailbox smoke commands. Cleanup is a CLI, with no HTTP route.
- References: [central backend guide](Proper_Backend/backend_guide.md), [Phase 1 spec](docs/SPEC.md), [technical design](docs/TRD.md), and [server README](server/README.md). `PHASE2.md` is absent in the working tree. Its last committed copy includes the attachment-first workflow and older mail-level rules. The current instructions limit approved live scoring to the previous Kolkata calendar month.

## Current HTTP contract

All 23 explicit routes are listed below. JSON keys are case-sensitive. Optional stored fields can be absent. Record IDs are 24 hexadecimal characters. Paged routes default to page 1, use 25 rows, and return `{page,total,items}` plus any listed additions. Dates are `YYYY-MM-DD` in Asia/Kolkata unless specified otherwise. Unexpected field handling varies by route and should be pinned in characterization tests.

Errors generally use `{error:{code,message}}`. Observed mappings in the code include 400 `INVALID_INPUT` and `RANK_LIMIT`, 401 `WRONG_CREDENTIALS`, 404 `NOT_FOUND`, 409 `SYNC_RUNNING` and `DEPARTMENT_EXISTS`, 429 `CONNECTION_LIMIT`, 503 `OFFLINE`, `DB_UNAVAILABLE` and `AI_PAUSED`, and 500 `INTERNAL`. Unmatched `/api` routes return the JSON 404. Paths outside `/api` use Express's fallback. Express supplies HEAD for GET routes and the CORS middleware handles preflight.

| Method and URL | Input | Success response |
| --- | --- | --- |
| GET `/api/status` | None | 200 `{connectionStatus:"connected"}`. Failed checks use the error envelope. |
| POST `/api/sync` | JSON `{from,to}`. Both dates required and inclusive, or both null for all. | 202 `{runId,status:"running"}`. |
| GET `/api/sync/current` | None | 200 `{runId,status,total,processed,failed,errorMessage?}`. Idle has a null run ID and zero counts. |
| GET `/api/sync/paused` | None | 200 `{items}`, each with `runId,status,from,to,total,processed,failed,errorMessage`. |
| POST `/api/sync/:runId/resume` | Run ID matches `run_` followed by 1–80 letters, digits, underscores, or hyphens. Body unused. | 202 `{runId,status:"running"}`. |
| GET `/api/emails` | Query `page,from,to,folder,q`. Dates are paired. Folder is case-insensitive All, Inbox, or Sent. Search is literal across subject, sender, and message ID. | 200 page plus `folderCounts:{all,inbox,sent}`. Rows have `id,subject,fromEmail,fromName,receivedAt,direction,folder,folderPath,hasAttachments,processingStatus,wasUnread,fileCounts`. |
| GET `/api/emails/:id` | Mail ID | 200 mail record plus `folderPath,attachments`. Includes `bodyText,uid,uidValidity,messageId,inReplyTo,references,toEmails,ccEmails,isBulk,failureStage,createdAt` when available, alongside the stored list fields. `wasUnread` defaults to null and `references` to an empty array. Attachment entries are public attachment records. |
| GET `/api/attachments` | Query `page` | 200 page. Rows include `id,fileId,emailId,originalName,extension,from,receivedAt,downloadStatus,downloadError,extractionStatus,extractionError`. |
| GET `/api/attachments/:id` | Attachment ID | 200 attachment record plus `storagePath,sha256,mailCount,from,receivedAt,method,ocrConfidence,lowConfidence,text,charCount,extractedAt`. The base record includes `id,emailId,fileId,uid,partId,originalName,extension,mimeType,sizeBytes,downloadStatus,downloadError,extractionStatus,extractionError,createdAt` when stored. |
| GET `/api/files/:fileId` | `file_` plus 64 lowercase hex characters | 200 raw file bytes. `Content-Disposition` is attachment for DOC and inline for PDF/DOCX. `nosniff` set and ranges disabled. |
| POST `/api/attachments/:id/retry` | Attachment ID, body unused | 202 `{id,downloadStatus,extractionStatus}` for a download retry or `{id,fileId,extractionStatus:"not_extracted"}` for an extraction retry. |
| GET `/api/stats` | None | 200 dashboard object. See fields below. |
| GET `/api/departments` | None | 200 `{items}`, sorted by name. Each department has `id,name,description,requiredSkills,isActive,updatedAt`. |
| POST `/api/departments` | JSON `name`, optional `description,requiredSkills,isActive`. Skills are trimmed and deduplicated case-insensitively. | 201 department object. |
| PATCH `/api/departments/:id` | Department ID and nonempty subset of `name,description,requiredSkills,isActive`. | 200 department object. |
| GET `/api/categorized` | Query `page,category,needsReview,q`. Category `all,resume,others`; review `true,false`; literal search. | 200 page. Rows have `id,subject,fromName,fromEmail,receivedAt,folder,analysis`. Analysis may include `category,status,categorySource,confidence,needsReview,reason,error,analyzedAt,analysisVersion`. |
| PATCH `/api/emails/:id/category` | Received mail ID and JSON `{category}` with `resume` or `others`. | 200 `{emailId,category,status,categorySource,needsReview}`. |
| GET `/api/candidates` | Query `page,department,priority,workMode,sort,skill,minScore,from,to`. Department is an ID, `all`, or `unassigned`. Sort `rating` or `recent`. Score 1–100; skill up to 100 characters; dates independently optional. Priority and work-mode values are listed below. | 200 page of candidate objects. |
| PATCH `/api/candidates/:id` | Candidate ID and nonempty subset of `departmentId,isViewed`. Department must be active or null. | 200 candidate object. |
| POST `/api/candidates/rank` | JSON `{role}` with nonblank text up to 1,500 characters. Requires both AI flags. | 200 `{ranking:[{id,score,reason,name}]}`; empty list when no eligible candidates. More than 100 candidates returns 400 `RANK_LIMIT`. |
| GET `/api/ai/status` | None | 200 `{enabled,pending,done,failed,usedToday,dailyLimit,pauseReason,scoreRun?}`. Request usage resets at UTC midnight. |
| POST `/api/ai/score-resumes` | No body required. Handler ignores the parsed body. Requires both AI flags. | 202 saved scoring run `{from,until,startedAt,completedAt?}`. `until` is exclusive. Active runs can be returned as-is. |
| POST `/api/ai/retry` | No body or empty JSON object. | 202 `{retried}`, zero if either AI flag is off or no mailbox is found. |

- **Candidate object:** `id,analysisVersion,resumeProfile,emailIds,fileId,name,skills,experienceYears,departmentId,departmentSource,workMode,workLocation,fieldWork,priority,isViewed,receivedAt,ratedAt,department`, as available. `department` is null or `{id,name,isActive}`. `resumeProfile` contains `overallScore` and `sections` for `skills,strengths,experience,projects,industryRelevance`, each with `score,reason,items`. Priority filter values are `all,view_first,worth_a_look,low,not_rated`. Work-mode filter values are `all,onsite,hybrid,remote,not_stated`.
- **Stats object:** `accountEmail,savedMails,folderCounts,records,uniqueFiles,duplicates,extracted,extraction,perDay,failedItems,needsAttention,analysis`. Extraction counts are `direct,ocr,queued,failed`. `perDay` contains seven `{date,mails,files}` rows. Attention entries include `type,emailId,attachmentId,subject,originalName,receivedAt,reason,storagePath,retry:{path,body}`. Analysis includes `categoryCounts,perDay,byDepartment,priorityCounts,unviewedViewFirst,needsReview,failed,ai`.
- **Field shapes:** The mail and attachment detail handlers spread stored fields after removing some internal fields. Characterization tests should cover actual serialization, including optional fields, legacy records, null values, and response errors. Sources: [route mounts](server/server.js), [route files](server/routes/), [library](server/controllers/library.js), [analysis](server/controllers/analysis.js), [dashboard](server/controllers/dashboard.js).

## Verification and known issues

| Check | Result | Evidence and limits |
| --- | --- | --- |
| `npm --prefix server run lint` | Passed | ESLint exited 0. |
| `npm --prefix server test` with both AI flags false and MongoDB runtime downloads off | 48 passed, 13 blocked at setup | The disposable MongoDB binary was unavailable. Passing checks included date logic, signatures and storage, extraction with fakes, status and CORS, department API with stubs, and Brainer's fake-provider checks. The 13 blocked cases included database-backed sync, API, indexes, rollback, and resume pipeline tests. No application assertion was reached in those cases. |
| `npm --prefix server run test:imap` | 1 passed | Synthetic loopback IMAP verified EXAMINE and PEEK with flags preserved. |
| `npm --prefix server run test:readers` | 2 passed | Native DOCX parsing and mixed PDF/local OCR passed on fixtures. |
| `npm --prefix server run test:acceptance:real` | Blocked at setup | This runner uses fake mail and real local reader libraries. Disposable MongoDB could not create its default binary cache. The earlier writable-cache retry failed with network `EACCES` during binary download. |
| Compare scoring entry points with the live-run restriction | Mismatch confirmed by source | The queue defaults to the previous Kolkata month. The manual scoring route persists a current-plus-previous window, which queue processing and retry can use. Ranking also considers saved profiles from both months. No live AI or mailbox checks were run. |
| Trace release packaging | Migration dependency confirmed by source | `release.js` copies the current layer directories. Once files move, packaging must include the new paths in the same milestone as each required move, or via a compatible packaging change first. |

## Guide gaps and security findings

- **Structure and tooling.** The project uses CommonJS, a layered layout, a combined app/startup file, custom validators, and `node:test`. The central guide calls for ESM, feature modules, separate `app.js` and `server.js`, Zod, and Vitest/Supertest. Business logic and database reads are mixed into controllers. Several controllers import other controllers, including dashboard → analysis, retry → library/status, and sync → library/status. Move the shared logic to the owning feature's service before creating cross-module imports.
- **API and error conventions.** The guide's `/api/v1`, success envelopes, validation error arrays, and list metadata differ from the current client contract. Existing fixed-size paging is useful, but `GET /api/departments` is unpaged. Some bodyless routes ignore unexpected payloads. Sync has its own error mapping, oversized JSON is mapped to 400, and shared handling can report Mongo errors as a database outage. Keep the observed contract in the move and ask before changing it.
- **Local access boundary.** Startup defaults to loopback, but `HOST` is configurable and is passed directly to `listen`. The API serves mail text, files, and candidate data and accepts mutations without application authentication, as designed for local use. CORS limits browser response sharing, and the route layer does not enforce origin as authorization. If exposed through a non-loopback bind or a proxy, the configured mailbox data and actions would be accessible to callers that can reach the service. Confirm the deployment boundary before changing bind or request behavior. Sources: [environment](server/config/env.js), [app configuration](server/server.js), [PRD](docs/PRD.md).
- **Resource controls.** The API has no HTTP rate limiter. Status checks may perform IMAP logins, and stats, department listing, and literal mail searches can be expensive. Search is regex-escaped, while search length and large offsets have limited application-level bounds. No service load or abuse test was run. Any added limits that reject previously accepted requests need approval.
- **Document and AI privacy.** IMAP certificate checks and read-only opens are present. Files use signature checks and hash-derived paths, and raw downloads set `nosniff`. Brainer masks contact fields in outgoing text, but OpenRouter requests explicitly allow provider data collection. A model can still receive other identifying text. Raw responses are stored in MongoDB with default exclusion from ordinary Mongoose queries. A scheduled job removes raw responses older than 30 days, while structured output remains. Treat provider policy and retention as owner decisions and keep both AI flags off during migration. Sources: [IMAP options](server/utils/imap.js), [file handler](server/controllers/library.js), [OpenRouter](server/utils/brainer/openrouter.js), [AI retention](server/utils/aiRetention.js).
- **Response field drift.** Mail detail, attachment detail, and candidate serialization largely return stored fields after targeted exclusions. A future schema addition can unintentionally appear in an API response. Capture existing fields first, and propose explicit selection separately if the change would alter legacy responses.
- **Guide auth examples.** JWT, registration, user roles, and session examples describe a different product scope. Mailbox credentials are IMAP client credentials loaded from local configuration. No user or video features are planned.

## Target structure and path mapping

Paths below are relative to `server/`. Multiple destination files mean a mixed source needs to be split. Keep database model and collection names, field names, indexes, and file paths stable. Wire queues and process lifecycle from startup. Keep dependencies one-way, with module-to-module access through a service or model. Only `app.js` mounts feature routers.

| Current path | Target path |
| --- | --- |
| `server.js` | `src/scripts/server.js` for the command entry point, `src/app.js` for Express setup, and `src/server.js` for lifecycle. |
| `config/env.js`, `config/connection.db.js` | `src/config/env.js`, `src/config/db.js`. Preserve the server-root .env and Storage resolution. |
| `middleware/api.js` | `src/middlewares/api.js` for the existing error and pagination behavior, and `src/middlewares/validate.js` for request validation. Route-specific validators stay with their feature. |
| `routes/status.js`, `controllers/status.js`, `utils/connectivity.js` | `src/modules/status/status.routes.js`, `status.controller.js`, `status.service.js`, and `connectivity.js`. Shared connection error messages are in `src/constants/connection-errors.js`. |
| `routes/sync.js`, paused route from `routes/library.js`, `controllers/sync.js`, `controllers/folder.js`, paused query from `controllers/dashboard.js` | `src/modules/sync/sync.routes.js`, `sync.controller.js`, `sync.service.js`, `sync-folder.service.js`, `sync.validator.js`. |
| `utils/imap.js`, IMAP transport helpers from `utils/mail.js` | `src/modules/mailbox/mailbox.service.js` and `mailbox-imap.js`, called by status, sync, and attachment services. |
| `models/index.js` | Split its schemas into `src/modules/mailbox/mail-account.model.js`, `src/modules/sync/sync-job.model.js`, `src/modules/mail/email.model.js`, and `src/modules/attachment/{attachment,extracted-content}.model.js`. Model registration is in `src/config/models.js`. |
| Mail routes and functions in `routes/library.js`, `controllers/library.js` | `src/modules/mail/mail.routes.js`, `mail.controller.js`, `mail.service.js`, `mail.validator.js`. Mailbox identity helpers go to `src/modules/mailbox/mailbox.service.js`. |
| Mail parsing in `utils/mail.js`, `utils/bulkHeaders.js`, `utils/headerBackfill.js` | `src/modules/mail/mail-parser.js`, `bulk-headers.js`, `header-backfill.service.js`. |
| Attachment and file routes and functions in `routes/library.js`, `controllers/library.js`, plus `controllers/attachments.js`, `controllers/retry.js` | `src/modules/attachment/attachment.routes.js`, `attachment.controller.js`, `attachment.service.js`, `attachment-retry.service.js`, `attachment.validator.js`. Inject the existing sync exclusivity function from the app composition layer. |
| `utils/storage.js`, `utils/extract.js`, `utils/extractionQueue.js` | `src/modules/attachment/storage.service.js`, `extract.js`, `extraction-queue.service.js`. Shared document metadata parsing is in `src/utils/document-info.js`. The child worker, fixtures, and OCR language-data resolution are preserved. |
| Stats route in `routes/library.js`, stats from `controllers/dashboard.js`, aggregation from `controllers/analysis.js` | `src/modules/dashboard/dashboard.routes.js`, `dashboard.controller.js`, `dashboard.service.js`; call feature services for analysis summaries. |
| `routes/departments.js`, `controllers/departments.js`, `models/Department.js`, `utils/department.js` | `src/modules/department/department.routes.js`, `department.controller.js`, `department.service.js`, `department.validator.js`, `department.model.js`. |
| Category routes and functions from `routes/analysis.js`, `controllers/analysis.js`, `models/MailAnalysis.js` | `src/modules/category/category.routes.js`, `category.controller.js`, `category.service.js`, `category.validator.js`, `mail-analysis.model.js`. |
| Candidate routes and functions from `routes/analysis.js`, `controllers/analysis.js`, `models/Candidate.js`, `utils/resumePriority.js` | `src/modules/candidate/` contains routes, controller, service, body and query validators, model, and `candidate-priority.service.js`. |
| AI status, score, and retry routes in `routes/analysis.js`, AI status from `controllers/analysis.js`, `utils/{resumeQueue,resumeScreen,rules}.js`, `models/ResumeDocument.js` | `src/modules/resume/resume.routes.js`, `resume.controller.js`, `resume.service.js`, `resume-queue.service.js`, `resume-screen.js`, `rules.js`, `resume-document.model.js`. Keep rule exports until their usage is agreed. |
| `utils/brainer/{index,selectModel,openrouter,mask,resumeOutput}.js`, `models/AiRequest.js`, `utils/aiRetention.js` | `src/modules/brainer/brainer.service.js`, `select-model.js`, `openrouter.js`, `mask.js`, `resume-output.js`, `ai-request.model.js`, `ai-retention.service.js`. |
| `utils/brainer/prompts.js` | `src/modules/brainer/prompts.js`, moved with the owner's approval. |
| `utils/{resetLegacyAi,pruneAiSchema}.js` | `src/modules/resume/reset-legacy-ai.service.js`, `prune-ai-schema.service.js`. Retain CLI entry points. |
| `utils/dates.js` | `src/utils/dates.js`, shared by mail, sync, dashboard, and resume. |
| `cleanup.js`, `backfill-headers.js`, `ai-reset-legacy.js`, `smoke.js`, `preflight.js`, `release.js`, `eslint.config.js`, `vitest.config.js` | `src/scripts/` with the same filenames and npm commands. |
| `tests/`, `package.json`, `package-lock.json`, `README.md`, `.env.example` | Retain these locations. CI stays in `.github/workflows/backend.yml`. |

Dependency placement matters when splitting the mixed files. Move the manual category correction write from `resumeQueue.js` into the category service so category does not depend on the resume queue. Let dashboard consume stats from category, candidate, and resume services. Use startup wiring for the sync lock shared with attachment retry.

### Possible retirement, awaiting approval

- Empty-directory placeholders under the existing layer folders may become redundant once their files move. Keep them until approved for removal.
- Legacy names such as `aiQueuedAt`, `joining_letter`, and `joining_proposal` are still used for cleanup, compatibility, or reading old records. The header backfill, legacy AI reset/pruning, cleanup, release, preflight, and smoke commands also have explicit entry points. Keep all of them in scope for migration.
- No code was confirmed unused in this inspection. List any later candidate in this log with reference-search evidence and ask before removing it.

## Step 2 checklist

The owner approved Step 2. For each feature, write and run characterization tests before moving it, use disposable MongoDB or stubs with synthetic fixtures, repeat the checks after the move, and commit that feature separately. Record the results here. Keep any behavior or security fix in a separate commit and get approval before changing a contract.

### Implementation log

- Branch created on owner's approval. No existing working-tree changes were staged.
- Startup and release characterization tests passed against the old layout. `node --test tests/startup.test.js tests/status.test.js tests/unit.test.js` passed 19 tests before source movement. The status characterization was then extended to assert the full response and check order for the next baseline run.
- Cached MongoDB 8.3.16 in a temporary test directory. With both AI flags false and runtime downloads disabled, `npm --prefix server test` passed 72 tests, with one OCR test reserved for `test:acceptance:real`, and zero failures.
- Split startup from the Express factory under `server/src/`. Kept `server/server.js` as the launcher and existing import path. Added recursive `src/` packaging with release characterization. After the move, lint and all 19 startup, status, and unit checks passed.
- `test:acceptance:real` passed all eight checks, including a scanned PDF through the attachment API, using synthetic records and disposable MongoDB.
- Moved status routes, connection checks, and the network probe into `src/modules/status/`. Shared error text now lives in `src/constants/connection-errors.js`. The original status and error payloads passed characterization before the move. Afterward, lint and all 23 checks passed across status, startup, IMAP provider, sync, and attachment fixtures.
- Moved department routes, controller, validation, seeding, and model into `src/modules/department/`. Three department checks passed before the move. Lint and nine checks passed afterward, covering department contracts, seeding, indexed models on disposable MongoDB, and release startup.
- Moved the mailbox account schema, endpoint matching, TLS client, and folder selection into `src/modules/mailbox/`. Before the move, eight mailbox checks passed, including the new endpoint-scoping test. Afterward, lint and 27 checks passed, including database indexes, synthetic read-only IMAP, status, header backfill, and packaged startup.
- Moved mail list and detail, Email model, message parsing, and header backfill into `src/modules/mail/`. Seven contract and backfill checks passed before the move. Afterward, lint and 17 checks passed, including literal search, account isolation, legacy fields, sync-driven dashboard counts, and released app imports.
- Moved attachment list, detail, and raw files into `src/modules/attachment/`. The pre-move API test passed with added pagination and file-header assertions. Afterward, lint and seven checks passed across the library, retry, local cleanup, dashboard, and release startup.
- Moved attachment models, storage and download services, extraction queue, and reader worker under `src/modules/attachment/`. Eight preliminary checks passed, including the new duplicate metadata assertion. Lint and 13 checks passed afterward, covering queue recovery, shared files, native DOCX/PDF and OCR, and release startup.
- Moved sync routes, job model, folder logic, and paused-run queries into `src/modules/sync/`. The pre-move fixture passed with exact idle, invalid request, and conflict responses. The first post-move run found an old test import. After replacing old sync imports, lint and 15 focused checks passed, including the 40-of-100 resume scenario, paused runs, IMAP provider behavior, and attachment recovery.
- Moved attachment retry into the attachment module and injected the existing sync lock from app setup. The pre-move contract test passed for both retry response variants. Lint and seven checks passed after the move, covering retry, storage, sync recovery, and release startup.
- Moved `/api/stats` into its dashboard module. Four UI API checks passed before the move with added assertions for empty stats and disabled AI. Lint and eight checks passed afterward, covering both phases' stats, UI API behavior, and release startup.
- Moved Brainer's provider, model selection, masking, validation, AI request model, and retention into `src/modules/brainer/`. That milestone kept prompts at their original path. Eleven fake-provider and retention checks passed before moving. Afterward, lint and the focused tests passed. The parallel run hit a disposable MongoDB launch timeout in the resume suite, which then passed in isolation.
- Moved category queries, corrections, and the MailAnalysis model into `src/modules/category/`. The pre-move Phase 2 suite passed with exact manual correction responses and persistence assertions. Lint and six Phase 2, resume, and startup checks passed after the move.
- Moved candidate list, edits, ranking, priority logic, and the Candidate model into `src/modules/candidate/`. Four pre-move tests passed with added ranking gate and candidate response assertions. Lint and seven focused tests passed afterward, covering both phases' AI boundaries, candidate edits and filters, and fake ranking.
- Moved resume screening, scoring, retry, status, and legacy maintenance helpers into `src/modules/resume/`. Dashboard analysis now uses the category, candidate, and resume services directly. Four pre-move checks passed with exact disabled-scoring and invalid-retry responses. Lint and all 10 focused checks passed after the move. The scoring and ranking windows were preserved.
- Moved configuration, model registration, API middleware, and date utilities under `src/`. Preserved the original `Storage/` and `.env` bases and removed an import cycle between mail and attachment by passing the existing attachment queries from app setup. Four pre-move config/unit checks passed. Lint and 25 checks passed afterward, and a source check confirmed one-way dependencies across all 11 modules.
- Converted the backend and existing test entry points to ESM. Kept `createRequire` for runtime package resolution and lazy readers where needed. The first release smoke check identified that ESM does not use `NODE_PATH`. The fixture now links dependencies from the release directory, and the full suite passed with 75 passes, zero failures, and the separate OCR case skipped. Lint also passed. Source checks confirmed the original 23 route methods and URLs and one-way imports across the 11 modules.
- Added Zod validation for mutation bodies, sync parameters, IDs, and page numbers while preserving error codes and messages. Added four Vitest/Supertest contracts to the existing test and CI runs. Lint, all four contract checks, and 14 focused Node checks passed across sync, API, departments, and the resume pipeline.
- Moved mail, attachment, category, and candidate list parsing to request validators and added route-level validation for raw file IDs. Lint, four Vitest contracts, and nine focused API and resume checks passed with the original filters, error messages, and pagination.

### Final backend verification

| Check | Result |
| --- | --- |
| `npm --prefix server run lint` | Passed. |
| `npm --prefix server test` | 75 Node tests passed, with one OCR case delegated to the separate acceptance runner. All four Vitest/Supertest contracts passed. |
| `npm --prefix server run test:acceptance:real` | Eight checks passed, including a scanned page through the real OCR worker and attachment API. |
| `npm --prefix server run test:imap` and `npm --prefix server run test:readers` | One read-only loopback IMAP check and two native document reader checks passed. |
| Startup and release tests | The packaged entry loaded and kept `.env` and `Storage/` outside the release. The release fixture also verified the startup error for missing configuration. |
| Source and dependency checks | The 23 original method/URL pairs and one-way imports across 11 modules were verified. `npm ls --depth=0` passed. |
| Clean lockfile installation and preflight | `npm ci --offline --ignore-scripts` installed all dependencies in an isolated directory. Preflight passed with synthetic settings and a writable temporary storage directory. |

All local database checks used disposable MongoDB. Mailbox and AI provider tests used fixtures. Live mailbox, OpenRouter, and deployed CI verification were outside these checks.

### Brainer prompt relocation

- Moved the unchanged prompt file into `src/modules/brainer/` on the owner's request. Updated imports and release packaging, and removed the empty `server/utils/brainer/` directory. ESLint and all 14 focused Brainer, resume pipeline, and startup/release tests passed.

### Backend script relocation

- Moved all nine top-level backend JavaScript files into `src/scripts/`. Updated npm, the development launcher, release packaging, and test imports. Scripts resolve `.env` and `Storage/` from the server or release root.
- The release test verified the nine bundled scripts and ran preflight from outside the artifact using synthetic settings. Lint passed, `npm test` passed 75 Node tests and four Vitest contracts, and all eight dedicated OCR acceptance checks passed.

- [x] Create a new Git branch and establish the full local test baseline with a disposable MongoDB binary. Record existing workspace changes and preserve them.
- [x] Split app construction from startup and add packaging coverage for migrated paths.
- [x] Move status and its connectivity checks.
- [x] Move departments, model, and seed logic.
- [x] Move mailbox connection and account identity.
- [x] Move mail list, detail, parsing, and header backfill.
- [x] Move attachment browsing and raw file serving.
- [x] Move storage, attachment downloads, and extraction queue/worker.
- [x] Move sync and paused-run behavior.
- [x] Move attachment retry and preserve its shared sync lock.
- [x] Move dashboard stats.
- [x] Move Brainer and request retention with fake-provider checks.
- [x] Move category reads and manual category correction.
- [x] Move candidate reads and edits, then rank handling.
- [x] Move resume screening, scoring, retry, and AI status.
- [x] Move shared configuration, middleware, and date utilities. Verify module dependencies and packaged entry points.
- [x] Convert backend source, startup, commands, and the original suite to ESM.
- [x] Adopt Zod and run API contract tests with Vitest and Supertest. Preserve the original characterization suite and wire the new checks into CI.
- [x] Move existing list-query validation to the request boundary, preserving filter and pagination behavior.
- [x] Verify maintenance commands, app startup paths, release, backend lint, and the full synthetic test suite. Update README, CI, and this log.

## Questions for approval

1. The owner approved starting Step 2. Preserve `/api`, request and response formats, and database fields. Keep the remaining decisions open.
2. The owner approved moving `prompts.js` into the Brainer module and removing its old directory.
3. For a later behavior-fix commit, should manual resume scoring also be limited to the previous Kolkata month? Should on-demand ranking keep both months of saved profiles?
4. Is the app intended to remain loopback-only? Should an explicit bind check, origin check for changes, or request limits be planned as separate fixes? They can affect existing callers.
5. Can you identify the current Phase 2 acceptance document, and is a local MongoDB test binary available? The full baseline needs the binary or permission to download it.
6. Should the earlier `prograss.md` remain as a historical plan? This report uses `progress.md` as the active log.
