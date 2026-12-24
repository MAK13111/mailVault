
# UI.md: MailVault frontend

## 1. Sources

- Look: `design/mailvault_design_system.md` (colours, fonts, spacing, radius, motion).
- Screens: `design/<screen>/screen.png` and `code.html`.
- Behaviour and API: `SPEC.md` and `TRD.md`.
- If they conflict: behaviour from SPEC/TRD, look from the design, this file for the rest.
- All names, numbers and text in the designs are samples. Show only API data.
- Rewrite the HTML as React components. Do not paste whole pages or use CDN scripts.

## 2. Setup

React (Vite), plain JavaScript, Tailwind. Put colour tokens in one theme file.
Light and Dark, with the choice remembered. Desktop first, max width 1280px.

## 3. Frame

Top bar: MailVault, Dashboard, All mails, Attachments & OCR, then Read-only badge,
connection state (Online, Offline, Wrong credentials) and theme toggle.
There is no "Connection & Setup" page and no login screen. IMAP connection settings and mailbox credentials come from the server environment.

## 4. Screens

### 4.1 Dashboard (`/`)

Follow `design/dashboard`: 4 figures, 7-day chart (mails and files), extraction
breakdown, failed items with Retry. The main button opens All mails.

### 4.2 All mails (`/mails`)

Follow `design/all_mails`: date filter, Start sync, folder tabs with counts, search,
table, detail panel on the right. The panel shows plain mail text and message IDs for conversation linking when available.

- While running: the strip shows progress and failed count.
- Paused: one strip per paused run for the active IMAP mailbox, including pauses caused by connection limits. Use the button "Resume sync" (not "Resume from 41",
  because resume also retries failed mails).
- Write strip text in plain words. Leave out "Single-sync lock".

### 4.3 Attachments list (`/attachments`)

Not in the design; build it in the same style. A dropdown cannot handle hundreds
of files. Table: File, From, Received, Status. 25 rows per page. Click opens 4.4.

### 4.4 File view (`/attachments/:id`)

Follow `design/attachments_ocr_viewer`. Add a back link. Keep the dropdown only as a
quick switch within the current page of the list.

- PDF: browser viewer. DOCX: `docx-preview`. DOC: "Preview not available" + Download.
- Failed: show the reason and appropriate retry action. Low OCR confidence: warning above the text.

## 5. States (every screen)

Loading skeleton, empty (with a next step), API error with Retry, offline banner,
wrong credentials banner. Status must use text, not colour alone.

## 6. Backend changes this design needs

Add these first, update `TRD.md` to match, and test them.

| Need                   | Change                                                                      |
| ---------------------- | --------------------------------------------------------------------------- |
| "Unread kept / Read"   | `emails.wasUnread` (boolean), from IMAP flags at fetch time               |
| Folder tabs and search | `GET /emails?folder=&q=` (subject, sender, messageId), with folder counts |
| Files column           | `/emails` returns the count of files by type                              |
| Detail panel           | `/emails/:id` returns uidValidity, uid, messageId, status, attachments    |
| File view header       | `/attachments/:id` returns storage path (relative), sha256, mail count    |
| Dashboard              | `/stats` also returns unique files, records, duplicates, account email    |
| 7-day chart            | `/stats` `perDay` = 7 days of `{ date, mails, files }`                |
| Failed items table     | `needsAttention` also returns the relative storage path                   |

Escape the search text before using it in a database query.

### 6.1 Approved behavior

- Use client/ for React and server/ for the API. Show Unknown for absent historical wasUnread. Do not re-fetch completed mail for flags.
- Use the selected dates for both the visible table and sync. Search subjects, sender names and addresses and message IDs literally. Apply the date and search to all folder counts before selecting a tab.
- GET /api/sync/paused supplies all paused runs. Use one strip per run, even when a newer run exists.
- GET /api/stats supplies account, totals, extraction breakdown, perDay and needsAttention. Chart the last seven Kolkata dates including today by mail receipt, counting completed attachment records. The unique file card and breakdown count physical files once.
- Include failed mails in the failed items table. Show subject when no filename exists and a dash when no relative path exists. Retry a failed mail through POST /api/sync for its received date. Merge a mail failed solely by one download into one row showing its attachment error and the mail-date retry. Separate independent failures. Use attachment retry for failed downloads and extractions and omit rejected files. Group shared extraction failures by file.
- Show Retry download or Retry extraction as appropriate. Display low confidence below 50%. Use the API retry path and body described in TRD section 6.3.

## 7. Build order

1. Theme, top bar, routing
2. Attachments list and File view
3. All mails and sync controls
4. Dashboard
5. All states, dark mode, check against the screenshots
