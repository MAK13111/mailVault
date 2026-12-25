# Auto Mail Reader

Single-user IMAP reader for Inbox and Sent. The Node.js server stores messages in MongoDB and PDF, DOC and DOCX attachments in local storage. It opens mail folders read-only and processes matching documents locally.

## Run and test

Use [server/README.md](server/README.md) for prerequisites, API routes, tests, safe cleanup, deployment and rollback. The backend lives in `server/` and the frontend lives in `client/`.

From the repository root, use Node.js 26 and install the dependencies once.

```sh
npm --prefix client ci
npm --prefix server ci
```

Configure `server/.env` with your Hostinger mailbox address and password and start MongoDB as described in the backend guide. When npm registry access is available, install the mail and extraction dependencies and the optional full DOCX preview renderer using the setup commands in the [backend guide](server/README.md) and [client guide](client/README.md).

Start both services from the repository root.

```sh
npm run dev
```

Vite starts at http://127.0.0.1:5173 first. The backend then starts on the port configured in `server/.env`, which defaults to 5000. Press Ctrl+C to stop both services.

### Backend checks

Run the following commands with npm registry access.

```sh
cd server
npm ci
npm run setup:mail
npm run setup:extract
npm run lint
npm test
npm run test:acceptance:real
npm run test:imap
npm run test:readers
npm audit
```

The setup commands resolve deferred dependencies and update the server manifest and lockfile. Keep both changes together. Once the full dependency set is locked, clean installs require only `npm ci`. Automated tests use isolated data. Run `npm run preflight` from `server/` to verify the local backend configuration.

## Phase 2 backend

The Phase 2 APIs are available in the same server. Keep AI_ENABLED and AI_BACKFILL_APPROVED false outside the approved live steps. Use npm --prefix server run test:integration for the database-backed Phase 2 checks with fake AI. The [backend guide](server/README.md) describes the routes, header recovery and test setup.

## Project references

- [Functional requirements](SPEC.md)
- [Technical design](TRD.md)
- [Product requirements](PRD.md)
- [Milestones and verification evidence](prograss.md)
- [GitHub Actions workflow](.github/workflows/backend.yml)

Never commit .env, Storage, backup files, credentials or personal messages. The release process packages allowlisted server code and manifests only.
