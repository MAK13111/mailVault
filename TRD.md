
# TRD: Mail Reading System

## 1. Overview and Context

**Problem:** mails and their attachments are read and downloaded by hand. Files get
duplicated and work is lost when the internet drops.

**Goals:** read all mails in read-only mode, save them once, download PDF/DOC/DOCX
attachments once, extract their text (with OCR) and show file and text together.

**Related documents:** [PRD.md](./PRD.md), [SPEC.md](./SPEC.md)

## 2. System Architecture

### 2.1 Concept diagram![1798011737641](image/TRD/1798011737641.png)

One change from the picture: "fetch UIDs greater than the last saved one" is not

used to decide what to skip. UIDs already `done` in the database are skipped, so
older date ranges are never missed. UIDs are also tied to a folder and `uidValidity`.

### 2.2 Components

```mermaid
flowchart LR
  UI[React frontend] -->|REST / JSON| API[Express API]
  API --> SYNC[Sync service]
  SYNC -->|IMAP over TLS, read-only| IMAP[(IMAP mailbox)]
  SYNC --> DB[(MongoDB Atlas)]
  SYNC --> DISK[(Storage folder)]
  SYNC --> Q[Extraction queue]
  Q --> EXT[Text readers and OCR]
  EXT --> DISK
  EXT --> DB
  API --> DB
  API --> DISK
```

| Component        | Job                                            | Location                    |
| ---------------- | ---------------------------------------------- | --------------------------- |
| Frontend         | Date filters, progress, lists, file view       | `client/src`            |
| API              | Validate requests, send responses              | `routes`, `controllers` |
| Sync service     | Connection checks, search, fetch, resume       | `controllers`             |
| Helpers          | IMAP client, storage, hashing, OCR             | `utils`                   |
| Extraction queue | One file at a time, so fetching is not blocked | `utils`                   |

### 2.3 Folder structure

```text
mern-app/
├── server/
│   ├── config/        # DB connection (connection.db.js), env setup
│   ├── controllers/   # Request handlers and business logic
│   ├── middleware/    # Error handling, validation
│   ├── models/        # Mongoose schemas
│   ├── routes/        # Express routes
│   ├── utils/         # IMAP, storage, OCR, helpers
│   ├── Storage/       # Downloaded attachments (not committed)
│   ├── .env
│   ├── package.json
│   └── server.js      # Entry point, imports config/connection.db.js
├── client/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env
│   └── package.json
├── .gitignore
└── README.md
```

## 3. Tech Stack and Dependencies

| Area     | Choice                                                            |
| -------- | ----------------------------------------------------------------- |
| Frontend | React (Vite), Tailwind, `docx-preview` for DOCX                           |
| Backend  | Node.js (LTS), Express                                            |
| Database | MongoDB Atlas, Mongoose                                           |
| Mail     | `imapflow` (configured IMAP_HOST and IMAP_PORT, implicit TLS), `html-to-text`          |
| Text     | `pdf-parse` (PDF), `mammoth` (DOCX), `word-extractor` (DOC) |
| OCR      | `pdf-parse` (renders selected pages), `tesseract.js` (English)      |
| Other    | `dotenv`, `file-type` (signature check)                       |

Pin exact versions in `package.json` and commit the lock files.

**No Redis, Kafka or other message broker.** The extraction queue is a simple
in-memory list in `utils`. On restart it is rebuilt from `not_extracted` records.

## 4. Architecture Logic

### 4.1 Sync flow

```mermaid
flowchart TD
  A[User picks date range] --> B{Internet on?}
  B -- No --> B1[Show Offline]
  B -- Yes --> C{Login correct?}
  C -- No --> C1[Show Wrong credentials]
  C -- Yes --> D[Create one job each for Inbox and Sent]
  D --> E[Open folder read-only, read uidValidity]
  E --> F[Search UIDs by date]
  F --> G[Remove done UIDs, keep those with missing files]
  G --> H{Any UID left?}
  H -- No --> Z[Job completed]
  H -- Yes --> I[Fetch next mail, oldest first]
  I --> J[Save mail as pending]
  J --> K[Save attachments]
  K --> L{All saved?}
  L -- Yes --> M[Mark mail done]
  L -- No --> N[Mark mail failed]
  M --> O[Update progress]
  N --> O
  O --> H
```

### 4.2 Sequence

```mermaid
sequenceDiagram
  participant U as Frontend
  participant S as Backend
  participant G as IMAP server
  participant D as MongoDB
  participant F as Storage
  U->>S: POST /api/sync (from, to)
  S->>G: Login and open folder read-only
  S->>G: Search UIDs by date
  S->>D: Which UIDs are already done?
  loop each new UID
    S->>G: Fetch mail and parts
    S->>D: Save mail (pending)
    S->>F: Save files and metadata.json
    S->>D: Save attachments, mark mail done
  end
  U->>S: GET /api/sync/current
  S-->>U: Progress
```

### 4.3 Saving an attachment

```mermaid
flowchart TD
  A[Supported attachment] --> B{emailId + partId done and file exists?}
  B -- Yes --> S[Skip]
  B -- No --> C[Download to Storage/.tmp, compute sha256]
  C --> V{Valid type and up to 25 MB?}
  V -- No --> R[Delete temp, mark rejected]
  V -- Yes --> D{sha256 already stored?}
  D -- Yes --> E[Delete temp, reuse fileId and status]
  D -- No --> F[Create fileId folder, move file, write metadata.json]
  E --> G[Mark attachment done]
  F --> G
  F --> H[Add to extraction queue]
```

```text
Storage/
├── .tmp/
└── file_<id>/
    ├── file.pdf          # or file.docx / file.doc
    └── metadata.json
```

```json
{ "fileId": "file_<id>", "mailId": "<messageId of first mail>", "sha256": "<hash>" }
```

### 4.4 Text extraction

```mermaid
flowchart TD
  A[Queued file] --> B{Type?}
  B -- DOCX or DOC --> C[Read text directly]
  B -- PDF --> D[Read text layer]
  D --> E{Under 100 characters per page?}
  E -- No --> G[Save text]
  E -- Yes --> F[Pages to images, run OCR]
  C --> G
  F --> G
  G --> H[Status extracted]
  A -. any error .-> X[Status failed with reason]
```

### 4.5 Job states

```mermaid
stateDiagram-v2
  [*] --> running
  running --> completed
  running --> paused : internet lost or restart
  paused --> running : resume
  running --> failed : login rejected
  completed --> [*]
  failed --> [*]
```

Sent discovery lists selectable folders and prefers the \Sent flag. When no folder advertises it, validate IMAP_SENT_FOLDER against that list. The job persists the actual path before opening it. If no usable folder is configured, pause and show the listed paths. Resume searches the date range again, skips `done` mails and retries `failed` ones.
If `uidValidity` changed, match by `messageId` and update the stored UID.
A mail without a `messageId` is matched by sender, subject and received time.

## 5. Data Models and Database Schema

```mermaid
erDiagram
  MAIL_ACCOUNTS ||--o{ SYNC_JOBS : has
  MAIL_ACCOUNTS ||--o{ EMAILS : owns
  EMAILS ||--o{ ATTACHMENTS : contains
  EXTRACTED_CONTENTS |o--o{ ATTACHMENTS : "text for"
  MAIL_ACCOUNTS {
    objectId _id PK
    string email
    string imapHost
    int imapPort
    string connectionStatus
    date lastCheckedAt
    date createdAt
  }
  SYNC_JOBS {
    objectId _id PK
    objectId accountId FK
    string runId
    string folder
    string folderPath
    string uidValidity
    date dateFrom
    date dateTo
    string status
    number lastProcessedUid
    number totalFound
    number processedCount
    number failedCount
    string errorMessage
    date startedAt
    date finishedAt
  }
  EMAILS {
    objectId _id PK
    objectId accountId FK
    string folder
    string uidValidity
    number uid
    string direction
    string messageId
    string inReplyTo
    array references
    string fromName
    string fromEmail
    array toEmails
    array ccEmails
    string subject
    string bodyText
    date receivedAt
    boolean wasUnread
    string failureStage
    boolean hasAttachments
    string processingStatus
    date createdAt
  }
  ATTACHMENTS {
    objectId _id PK
    string fileId FK
    objectId emailId FK
    number uid
    string partId
    string originalName
    string extension
    string mimeType
    number sizeBytes
    string sha256
    string downloadStatus
    string downloadError
    string extractionStatus
    string extractionError
    date createdAt
  }
  EXTRACTED_CONTENTS {
    objectId _id PK
    string fileId UK
    string text
    string method
    number ocrConfidence
    number charCount
    date extractedAt
  }
```

### 5.1 Status values

| Field            | Values                                |
| ---------------- | ------------------------------------- |
| connectionStatus | connected, offline, wrong_credentials |
| sync_jobs.status | running, paused, completed, failed    |
| direction        | received, sent                        |
| processingStatus | pending, done, failed                 |
| downloadStatus   | pending, done, failed, rejected       |
| extractionStatus | not_extracted, extracted, failed      |
| method           | pdf_text, ocr, docx_text, doc_text    |

A `rejected` file (too large or wrong type) is not retried and does not fail its mail.

### 5.2 Indexes

| Collection         | Index                                                                         |
| ------------------ | ----------------------------------------------------------------------------- |
| mail_accounts      | unique `email, imapHost, imapPort`                                                              |
| sync_jobs          | `runId`; `accountId, status`                                              |
| emails             | unique `accountId, folder, uidValidity, uid`; `messageId`; `receivedAt` |
| attachments        | unique `emailId, partId`; `sha256`; `fileId` (not unique)               |
| extracted_contents | unique `fileId`                                                             |

### 5.3 Data migration

Existing messages can omit wasUnread, failureStage and references. Mail detail returns [] for missing references. Preserve them without fetching the mailbox again. Later schema changes use a numbered,
repeatable script, run after an Atlas backup, with safe defaults for old records. The IMAP endpoint index replacement runs at startup and preserves all existing records.

## 6. API Specifications

Base path `/api`, JSON. No user login: the server listens on `127.0.0.1` only and
allows CORS only from the frontend address. Mail login comes from `.env`.

| Method | Path                    | Purpose                       |
| ------ | ----------------------- | ----------------------------- |
| GET    | /status                 | Internet and mail login state |
| POST   | /sync                   | Start a sync                  |
| GET    | /sync/paused            | All paused runs               |
| GET    | /stats                  | Dashboard and retry actions   |
| GET    | /sync/current           | Progress                      |
| POST   | /sync/:runId/resume     | Resume a paused run           |
| GET    | /emails?page=&from=&to=&folder=&q= | All mails, 25 per page        |
| GET    | /emails/:id             | One mail                      |
| GET    | /attachments?page=      | Attachment list               |
| GET    | /attachments/:id        | Details and extracted text    |
| GET    | /files/:fileId          | Raw file                      |
| POST   | /attachments/:id/retry  | Retry download or extraction  |

### 6.1 Payloads

```json
// POST /sync  (both null = All)
{ "from": "2026-12-01", "to": "2026-12-23" }
// 202
{ "runId": "run_01", "status": "running" }

// GET /sync/current
{ "runId": "run_01", "status": "running", "total": 100, "processed": 40, "failed": 1 }

// GET /attachments
{ "page": 1, "total": 52, "items": [ { "id": "...", "fileId": "file_...",
  "originalName": "report.pdf", "from": "a@example.com",
  "receivedAt": "2026-12-22T09:30:00Z", "extractionStatus": "extracted" } ] }

// GET /attachments/:id
{ "id": "...", "fileId": "file_...", "extractionStatus": "extracted",
  "method": "ocr", "ocrConfidence": 87, "text": "..." }

// Any error
{ "error": { "code": "WRONG_CREDENTIALS", "message": "Check mailbox address and password" } }
```

### 6.2 Error codes

| HTTP | Code                     | When                           |
| ---- | ------------------------ | ------------------------------ |
| 400  | INVALID_INPUT            | Bad date, id or page           |
| 401  | WRONG_CREDENTIALS        | IMAP server rejects login            |
| 404  | NOT_FOUND                | Unknown record or missing file |
| 409  | SYNC_RUNNING             | A sync is already running      |
| 429  | CONNECTION_LIMIT               | IMAP connection limit reached            |
| 503  | OFFLINE / DB_UNAVAILABLE | No internet or database        |
| 500  | INTERNAL                 | Unexpected error               |

### 6.3 MailVault additions

Results are scoped to the configured IMAP host, port and mailbox address. The account index is unique across those three fields. Legacy accounts without an endpoint remain stored and are excluded from the active mailbox scope. On startup, create the scoped index before removing the legacy email-only unique index. GET /emails accepts page, paired inclusive from/to dates, folder (All, Inbox or Sent, case insensitive) and q. Search is literal and case insensitive across subject, fromName, fromEmail and messageId. Escape regex characters. folderCounts { all, inbox, sent } uses the date and search filters across all pages before applying folder. total describes the selected folder. Each row includes wasUnread (true, false or null), processingStatus and fileCounts { pdf, doc, docx } for completed downloads. GET /emails/:id also returns uidValidity, uid, messageId, inReplyTo, references, folderPath, plain bodyText and attachments. The folder label remains INBOX or Sent.

Fetch flags read-only and preserve the first known wasUnread. Old records without flags return null with no backfill. Optional failureStage (mail or attachment) distinguishes independent processing errors. New optional fields require no migration of existing records.

GET /attachments/:id adds storagePath, sha256 and mailCount. Paths use Storage/file_<hash>/file.<ext> or null without a file. Count distinct referring email IDs within the account.

GET /sync/paused returns { items } newest first. Each run includes runId, status, from, to, total, processed, failed and errorMessage. Combine all folder jobs for a paused run, including completed folders, and exclude active runs.

GET /stats returns accountEmail, savedMails, folderCounts, uniqueFiles, records, duplicates, extracted, extraction { direct, ocr, queued, failed }, failedItems, perDay and needsAttention. records counts completed attachment downloads. duplicates equals records minus uniqueFiles. The extraction breakdown counts each stored file once. perDay contains seven { date, mails, files } entries in ascending order through today in Asia/Kolkata. Use receivedAt for mail and its saved attachment records, including duplicate references. Fill missing days with zeros.

needsAttention contains type (mail, download or extraction), emailId, attachmentId when applicable, subject, originalName, receivedAt, reason, storagePath and retry { path, body }. All retries use POST. For failed mail, send { from, to } to /api/sync with both dates set to the received Kolkata day. Merge a sole causal download failure into that mail row. For multiple causal downloads show one row per failed part. For historical mail without failureStage, infer an attachment cause from failed downloads. Keep independent mail errors separate. Group extraction failures by fileId. Attachment retries use /api/attachments/:id/retry with no body. Exclude rejected files. failedItems equals the number of actionable rows.

## 7. Non-Functional Requirements

### 7.1 Performance targets (to be measured)

| Item                      | Target                                        |
| ------------------------- | --------------------------------------------- |
| List APIs                 | under 500 ms for 25 rows                      |
| Mails without attachments | at least 60 per minute                        |
| OCR                       | under 15 s per page                           |
| Memory                    | files streamed to disk, one OCR job at a time |

### 7.2 Scalability

Built for one user, one mailbox and about 50,000 mails. Process in batches of 50.
If the IMAP server reports a connection limit during a run, pause it. Manual resume reuses the saved dates and folder paths.
Atlas storage grows with mail text: check the size limit of the chosen plan.

### 7.3 Security

- Secrets only in `.env`; never in the database, logs or Git.
- Folders opened read-only; fetch must not mark mails as read.
- Atlas: TLS, a least-privilege DB user and an IP allow list.
- Never build a path from the sender's file name; validate `fileId`.
- Check file signature, not only the extension. Never run downloaded files.
- Show mail text as plain text to avoid script injection.

### 7.4 Privacy and compliance

Mails hold personal data. Keep it on this computer and Atlas only, send it to no
other service, and allow full deletion (DB records and Storage). Check which data
protection laws apply to your organisation.

## 8. Edge Cases and Error Handling

| Case                               | Behaviour                                               |
| ---------------------------------- | ------------------------------------------------------- |
| Offline at start                   | Do not start; show Offline                              |
| Wrong password                     | Show message; no retries                                |
| Internet drops mid-sync            | Retry 3 times (2, 8, 30 s), then pause                  |
| App crashes or restarts            | `running` jobs become `paused`; `.tmp` is cleared |
| IMAP server limit reached                | Pause; resume manually later                            |
| Atlas unreachable                  | Pause; no mail is marked done                           |
| Disk full                          | Pause with a clear message                              |
| File over 25 MB or fake extension  | Mark `rejected` with reason                           |
| Password-protected or corrupt file | Extraction `failed` with reason                       |
| Same name, different content       | Separate folders                                        |
| Same content, different mails      | One file, two attachment records                        |
| File deleted from Storage          | Downloaded again on next sync of that mail              |
| Mail deleted from IMAP server            | Saved copy stays                                        |
| No subject, body or messageId      | Save with empty values and fallback match               |
| Second Fetch click                 | 409 SYNC_RUNNING                                        |

To support the deleted-file case, the sync checks that each file of a `done` mail
exists in the chosen range and downloads any that are missing.

**Date rules:** IMAP search uses dates only. Search one day wider on both sides, then
filter by received time in Asia/Kolkata. "This week" starts on Monday.

## 9. Testing and Deployment

### 9.1 Tests

| Level       | Covers                                          |
| ----------- | ----------------------------------------------- |
| Unit        | Date ranges, hashing, type check, dedupe        |
| Integration | API with a test database and a fake IMAP server |
| Manual      | Real test mailbox                               |

Must pass: repeat sync adds nothing; Today then All misses nothing; disconnect at
40 of 100 then resume gives 100; duplicate file stored once; scanned PDF gives
text; unread mail stays unread; wrong password saves nothing.

### 9.2 CI pipeline

On each pull request: `npm ci`, lint, unit tests, integration tests, frontend build,
dependency audit. Merge only when all pass. CI uses no real mail credentials.

### 9.3 Deployment (one computer)

1. Back up Atlas and `Storage/`.
2. Check out the release tag and run `npm ci` in both folders.
3. Fill `.env`: MONGODB_URI, IMAP_HOST, IMAP_PORT (993 for Hostinger), MAIL_USER, MAIL_PASSWORD, optional IMAP_SENT_FOLDER, STORAGE_PATH, PORT.
4. Build the frontend, start `server.js`, check `/api/status`.

### 9.4 Feature flags

`.env` values: `OCR_ENABLED` and `SYNC_SENT_ENABLED` (both `true` by default).

### 9.5 Rollback

Stop the server, check out the previous tag, run `npm ci`, rebuild and start.
Restore the Atlas backup only if the schema changed. Keep `Storage/`; restore it
from backup only if files were damaged.

