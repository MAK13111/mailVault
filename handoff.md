# MailVault handoff

## Current state

- The Phase 1 archive is intact. The live reset preserved 189 emails, 97 attachment records, and 96 extracted texts. No attachment files were touched.
- The reset removed 77 old mail analyses, 78 AI candidate profiles, 205 AI requests, and one replay checkpoint. No manual category or department corrections were present.
- The replacement backend is implemented in server/. AI_ENABLED and AI_BACKFILL_APPROVED are both false. The replacement workflow has made no live AI requests.
- Backend lint passed. After removing the retired workflow and its tests, the default backend suite passed 68 tests with zero failures. The default OCR skip passed in the separate 8-test real OCR acceptance suite.

## Replacement workflow

The backend screens extracted Inbox attachments from the previous calendar month in Asia/Kolkata. Only likely resumes go to Brainer. It sends masked attachment text and company context. The mail body and subject stay local.

Each distinct qualifying attachment gets one request on the normal success path, and duplicate copies reuse the completed result. MongoDB stores the document status and successful request ID in resume_documents and the validated scores and evidence in candidates.resumeProfile. Each profile has evidence and scores from 1 to 100 for practical experience (40% of the overall score), projects (20%), skills (20%), industry relevance (15%), and strengths (5%). Brainer supplies the scores. The optional RESUME_INDUSTRIES setting supplies company context alongside active departments.

- GET /api/candidates accepts skill and minScore filters. Candidate rows include resumeProfile.overallScore and resumeProfile.sections.
- POST /api/candidates/rank accepts a JSON body with a role string. It ranks saved profiles from the current and previous calendar months and returns candidate IDs, names, fit scores, and reasons. Stored resume scores stay intact.
- Manual category and department corrections remain supported.

## Frontend complete

- The Resumes page shows the saved 100-point score, five section scores, reasons, and evidence in the candidate inspector.
- Skill and minimum-score filters use the candidates API. Role ranking shows fit scores and reasons separately and handles pending, empty, failed, and paused states.
- Frontend lint, all 22 unit tests, the production build, and the Chromium browser suite passed. Browser fixtures covered keyboard filter and role submission, AI paused, ranking results and errors, and mobile layout.
- The Resumes date filter is independent of the scoring button. The button queues the current month and last month in Kolkata, and the Dashboard follows the run. Resume and Others are the available categories. Live scoring awaits AI enablement.

See prograss.md for the milestone checklist and PHASE2.md for the current workflow. Keep the live AI flags off until the owner approves processing the archive.
