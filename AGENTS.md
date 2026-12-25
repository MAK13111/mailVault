
# AGENTS.md

## Read first

1. `PHASE2.md`: the current work, including Brainer
2. `SPEC.md`: what Phase 1 must keep doing
3. `TRD.md`: folder structure, existing schema and API
4. `PRD.md`: why, and the screens
5. `UI.md` and `design/`: the look, for frontend work

For AI analysis, `PHASE2.md` overrides the other documents.

## Rules

- Keep the code simple: small functions, clear names, no extra layers.
- MERN only. No Redis, Kafka, Docker or microservices.
- Plain JavaScript.
- Mail access is read-only. Never send, delete, move or mark mails.
- Never commit `.env` or `Storage/`. Never log keys, passwords or mail text.
- Only Brainer may call an AI model, and only free models.
- Screen extracted attachments locally for the previous calendar month in Kolkata. Only send text that passes as a resume to Brainer. Rank saved profiles on demand.
- Keep all prompt text in `server/utils/brainer/prompts.js`. That file contains
  only prompts and their versions, no logic.
- Do not break Phase 1. Its tests must keep passing.
- Tests use fake data and fake AI responses, never real resumes.
- If the documents conflict or something is missing, ask before guessing.

## Current task: Phase 2 backend only

- Phase 1 is complete. Build the Phase 2 backend inside `server/`.
- Do not create or edit anything in `frontend/`. Start it only when I ask.
- Finish all backend code. No placeholders, TODOs or fake data in the app.
- Before coding, compare `PHASE2.md` with the existing models and list differences.

## Backend build order (test each step, then continue)

1. Models, indexes, `emails.isBulk`, departments and their API
2. Brainer: `prompts.js`, model selection, OpenRouter call, masking, validation
3. Previous-month attachment screening and resume analysis queue
4. Save model-selected departments, candidate profiles and section scores
5. Remaining APIs from `PHASE2.md` section 8, including `GET /api/stats`
6. Backend tests from `PHASE2.md` section 13
7. Keep AI off until the owner approves a live run. Limit that run to the previous calendar month.

Keep `AI_ENABLED=false` until step 7 and until I turn it on.

## The backend is complete when

- Every API in `PHASE2.md` section 8 works.
- All acceptance tests in section 13 pass.
- Phase 1 tests still pass.
- `README.md` explains how to run and test it.
- You report anything you could not test (for example, real OpenRouter calls).
