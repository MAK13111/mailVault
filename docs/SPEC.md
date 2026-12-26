
# SPEC: Mail Reading System (Phase 1)

## 1. Summary

Reads a mailbox in read-only mode, saves mails, downloads supported attachments,
extracts their text (with OCR when needed) and shows file and text side by side.

## 2. Scope

In: mail reading (Inbox and Sent), date filters, attachment download,
text extraction, OCR, UI.
Out: all AI features, sending or changing mails.

## 3. Behaviour

### 3.1 Start checks

- S1. Check the internet connection. If offline, show "Offline" and do not start.
- S2. Check the login (mailbox address and password). If wrong, show "Wrong credentials".

### 3.2 Fetching

- F1. UI offers: Today, This week, All, Custom range.
- F2. Frontend sends only dates. Backend does the fetching.
- F3. Connect to the configured IMAP host and port over TLS with certificate verification. Find Sent by its \Sent flag. If no selectable folder has that flag, use IMAP_SENT_FOLDER after checking the server folder list. Folders are opened read-only. Unread mails stay unread.
- F4. Each mail is saved as soon as it is read.
- F5. Only one sync runs at a time.

### 3.3 No repeats

- D1. A mail marked `done` is never fetched again.
- D2. Mail identity: IMAP endpoint and mailbox address + actual folder path + uidValidity + uid.
- D3. If uidValidity changes, match by messageId before saving.
- D4. Attachment identity: emailId + partId.
- D5. Files with the same sha256 are stored and extracted only once.

### 3.4 Attachments

- A1. Only PDF, DOC and DOCX are saved.
- A2. Path: `Storage/file_<id>/file.<ext>` with `metadata.json`.
- A3. `metadata.json` holds `fileId`, `mailId` (messageId of first mail), `sha256`.
- A4. One mail can have many attachments.

### 3.5 Extraction

- E1. PDF: read text directly; if little or none, use OCR.
- E2. DOCX and DOC: read text directly.
- E3. Status: `not_extracted`, `extracted`, `failed`.
- E4. A failed file can be retried from the UI.

### 3.6 Failures

- X1. Internet lost: job becomes `paused`. Saved data stays.
- X2. Resume skips everything already `done`. Connection-limit errors pause active runs. Resume uses the saved dates and resolved folder path within the same mailbox.
- X3. One bad mail or file does not stop the job.
- X4. A half-downloaded file is never marked `done`.

### 3.7 MailVault UI and dashboard

- U1. Use the existing client/ and server/ directories. Display only saved API data.
- U2. Capture wasUnread from IMAP flags at first fetch. Missing historical flags mean Unknown. Never re-fetch completed mail to fill this field.
- U3. Apply the same inclusive Asia/Kolkata dates to the list and sync. Count All, Inbox and Sent after date and literal search filtering, before the selected folder. Search subject, sender name/address and message ID.
- U4. Show file counts by type, mail identity and status. Save the In-Reply-To message ID and References message ID array for conversation linking. File details show a relative storage path, SHA-256 and distinct associated mails. Never expose absolute paths.
- U5. Show all paused runs, one Resume sync action per run. Allow a new run while older runs remain paused.
- U6. Show seven Kolkata calendar days ending today, including zero days. Count mails and saved attachment records by the parent mail's received date. Count physical files and extraction states by distinct file ID.
- U7. Include failed mails, failed downloads and failed extractions in needsAttention. Exclude rejections. Retry a mail by syncing its received date. If one failed attachment caused the mail failure, show one combined row with the mail retry and attachment reason. Show independent failures separately. Retry shared extraction failures once per file.

## 4. Acceptance criteria

1. Running the same date range twice adds no new records or files.
2. Fetching "Today" and then "All" misses no mail.
3. Disconnecting at mail 40 of 100 and resuming ends with 100 saved, none twice.
4. The same resume in two mails gives two attachment records and one file.
5. A scanned PDF shows OCR text.
6. No mail changes its read/unread state.
7. A wrong password gives a clear message and saves nothing.
