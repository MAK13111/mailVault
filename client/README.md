# MailVault client

Run these commands from client/ with the project Node version and npm registry access.

```powershell
npm ci
npm run setup:preview
npm run dev
```

Open http://127.0.0.1:5173/attachments with the backend running. VITE_API_BASE_URL defaults to http://127.0.0.1:5000/api. The client reads saved mail data from the API. A failed attachment retry updates local archive processing only.

Run setup:preview after each clean install to install docx-preview locally before starting Vite or building. Restart Vite after changing the renderer. Without this package, the offline renderer displays DOCX paragraphs as plain text. Browser PDF support is required for embedded PDF viewing. Legacy DOC files are download only.

## Verification

Frontend lint reuses ESLint from server/. Install the server dependencies before running the lint command.

```powershell
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The browser suite serves the production build on loopback, intercepts API requests and uses a fresh browser context. It can use installed Chrome on Windows or a CHROME_PATH override. CI installs the full DOCX renderer before the build.

## All mails

Open http://127.0.0.1:5173/mails. Today and This week use Asia/Kolkata, with Monday as the start of the week. Custom ranges include both dates. All covers the entire mailbox. Start sync uses only the dates. Search and folder tabs filter saved results. Select a subject to view its original unread state, plain text and files. Resume sync uses the paused run's original dates. While a sync runs, the page checks progress every two seconds.

## Dashboard

Open http://127.0.0.1:5173/ to view the saved account and totals. Hover over a day or use Tab for exact mail and file counts. The chart counts attachment records by mail receipt date in Kolkata. The extraction breakdown counts each stored file once. Retry mail starts a sync for the displayed date, including other mail on that day. Retry download and Retry extraction apply to the attachment.
