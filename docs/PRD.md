
# PRD: Mail Reading System

## 1. Problem

Mails and their attachments are opened and downloaded by hand. This is slow, files
get duplicated, and work is lost when the internet drops.

## 2. Product vision

An automated system that collects all mails from the mailbox in read-only mode,
saves their attachments once and makes the text easy to read and check.

## 3. User

The person who manages the mailbox and reviews its mails and files.

## 4. Goals

- Collect all mails from a chosen date range, with or without attachments.
- Never download the same file or read the same mail twice.
- Make the extracted text easy to check against the original file.
- Recover from internet failures without losing work.

## 5. Non-goals

- Sending, deleting, moving or marking mails.
- Multiple users, roles or multiple mailboxes.
- File types other than PDF, DOC and DOCX.
- Cloud file storage.

## 6. User stories

1. As a user, I want to know at once if I am offline or my password is wrong.
2. As a user, I want to fetch mails for today, this week, all time or custom dates.
3. As a user, I want to see progress while mails are being read.
4. As a user, I want a list of all attachments with their extraction status.
5. As a user, I want to open a file and see the raw file beside its text.
6. As a user, I want scanned documents to be read too.
7. As a user, I want to retry a file that failed.
8. As a user, I want to resume a stopped sync without starting over.

## 7. Screens

### 7.1 Top bar

- Connection status: Connected, Offline or Wrong credentials.
- Date filter: Today, This week, All, Custom.
- Buttons: Fetch mails, Resume (shown when a job is paused).
- Progress: processed / total, and failed count.

### 7.2 Attachments list

| Column     | Content                            |
| ---------- | ---------------------------------- |
| Attachment | Original file name and type        |
| Status     | Extracted, Not Extracted or Failed |

- Also shown per row: sender and received date.
- Newest first, with pages of 25 rows.
- Empty state tells the user to fetch mails.

### 7.3 Mails list

- All mails: sender, subject, date and an attachment mark.
- Opening a mail shows its text and attachments.

### 7.4 File view (opens from a row)

| Left            | Right             |
| --------------- | ----------------- |
| Actual raw file | Extracted content |

- A label shows how text was read: direct or OCR.
- Low OCR confidence shows a warning.
- Failed files show the reason and a Retry button.
- Old `.doc` files cannot be previewed: show a Download button instead.

## 8. Priorities

Must have:

- Login and internet checks.
- Read-only fetching with date filters.
- Duplicate protection and resume after failure.
- Download, local storage, text extraction and OCR.
- Mails list, attachments list and side-by-side view.

Should have:

- Retry button and OCR confidence warning.

## 9. Success measures

- 100% of mails and supported attachments in the chosen range are saved.
- 0 duplicate files after repeated syncs.
- 0 mails changed in the mailbox.
- Every failed item is visible with a reason.

## 10. Confirmed facts

- The mailbox is Hostinger Email with its mailbox password and IMAP over TLS.
- The app runs on one computer for one user, with no login screen.
- Mails and files are mainly in English.
- "This week" means Monday to today.
- OCR runs when a PDF has under 100 characters per page.
- The largest file accepted is 25 MB.

## 11. Risks

| Risk                   | Effect           | Response                                     |
| ---------------------- | ---------------- | -------------------------------------------- |
| Poor scan quality      | Wrong OCR text   | Show confidence, keep raw file beside it     |
| Very large mailbox     | "All" takes long | Save one by one, allow resume                |
| Disk failure           | Files lost       | Back up the Storage folder                   |
| Personal data in mails | Privacy harm     | Keep local, never commit Storage or `.env` |
