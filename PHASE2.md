# Current attachment-first resume workflow

This section supersedes the mail-level AI analysis and replay described below. Phase 1 still archives and extracts supported attachments as before.

- Use received mail dates in the previous calendar month in Asia/Kolkata. Screen each extracted attachment locally and record ignored documents. Pass only resume text to Brainer, with phone numbers and email addresses masked. Do not send the mail subject, body, or other attachments.
- Save per-candidate evidence and 1?100 scores for skills, strengths, practical work experience, projects, and industry relevance. The model supplies the overall score with weights of 40% practical experience, 20% projects, 20% skills, 15% industry relevance, and 5% strengths.
- Use active department descriptions and the optional RESUME_INDUSTRIES setting as company context. Preserve manual category and department corrections.
- Filter saved profiles through GET /api/candidates with skill or minScore. POST /api/candidates/rank accepts a role and ranks saved profiles from the current and previous calendar months using their structured evidence. The ranking does not change stored scores.
- The legacy reset previews counts by default. Run it with explicit confirmation to clear old AI results and requests while retaining corrections, department configuration, mail, attachments and extracted text.
- Resume document status is stored in resume_documents, with a unique index on accountId and fileId. This lets a duplicate attachment reuse screening and candidate results within the same mailbox.
- Candidate scores are stored in candidates.resumeProfile, and a successful resume document links to its AI request. The old 10-point fields, mail-level AI request reference, and trial/replay metadata are retired.
- Resumes can be filtered by received date in Asia/Kolkata using inclusive from and to dates. Category outputs and edits support Resume and Others. Historical joining labels appear in Others.
- POST /api/ai/score-resumes queues scoring for the current calendar month and the preceding calendar month in Kolkata. Priority is Low for 1?49, Worth a look for 50?69, and View first for 70?100. The active period is saved per mailbox, previously scored attachments reuse their results, and the Dashboard follows progress. Role ranking includes saved resumes from the same two-month period.
- Keep AI_ENABLED and AI_BACKFILL_APPROVED false until the owner wants to launch the new queue.

 .add

# Phase 2: AI Analysis with Brainer

## 1. Goal and scope

Put every received mail into one category. For resumes, assign a company
department, list skills, rate them and show work preference. The AI only sorts.
It never rejects, deletes, replies or changes the mailbox.

Categories: `resume`, `joining_letter`, `joining_proposal`, `others`.

- Analyze all old mails and every new mail, automatically after sync.
- Sent mails are not analyzed.
- **For AI analysis, this file overrides `TRD.md` and `SPEC.md`**, including the
  earlier rule that mail data is sent to no other service.

## 2. Architecture

```mermaid
flowchart LR
  SYNC[Sync and extraction] --> Q[AI queue]
  Q --> RULES[Simple rules]
  RULES --> B
  subgraph B[Brainer]
    P[Prompt and masking] --> M[Model selector]
    M --> C[OpenRouter client]
    C --> V[Validator]
  end
  C <--> OR[OpenRouter free models]
  C --> R[(ai_requests)]
  V --> S[Save AI department and rating]
  S --> DB[(mail_analysis and candidates)]
  DEPT[(departments)] --> P
  DEPT --> S
  DB --> API[Express API]
  API --> UI[Categories, Departments, Dashboard]
```

- **Brainer** is a module inside the backend, only for this system. It is the only
  code that calls an AI model.
- No Redis or Kafka. The queue is a list in memory, one mail at a time. On restart
  it is rebuilt from received mails with no finished `mail_analysis`.
- New mails go before old ones.

## 3. One AI request per eligible mail

The queue waits for attachments and header checks. The local bulk rule still
handles clear bulk mail without a supported document. Other eligible mail is
sent to Brainer once with its masked mail body, extracted attachment text and
active departments. The prompt asks the model to categorize first. For
`others`, `joining_letter` and `joining_proposal`, the model stops after the
category, confidence and reason. The backend rejects candidate fields for any
non-resume result.

For a resume, the same response provides each person's skills, experience,
recommended department, work preferences and rating. Failed requests can be
retried under the existing request limits. A user category correction is
preserved. An explicit correction to resume can queue analysis of that mail.

## 4. Brainer

### 4.1 Call

`brainer.run({ task, emailId, context })` returns
`{ output, modelId, requestId }`. It reads `OPENROUTER_API_KEY` from `.env`.

### 4.2 Choosing the model

1. At startup and every 6 hours, call `GET /api/v1/models/user`.
2. Keep models that are free (id ends in `:free`, prices are 0), take and return
   text, support `response_format`, have at least 8,000 context and are not expired.
3. Sort by `benchmarks.artificial_analysis.intelligence_index`, unscored last.
   If the scores are missing, read them from `GET /api/v1/models` by model id.
4. Keep the list **in memory**. There is no model collection.
5. Use the top model. On an error or invalid answer, try the next (3 at most).
   A rate-limited model is skipped for 10 minutes.

Never call a paid model. If the refresh fails, keep the current list. With no
list, mails stay `pending`.

### 4.3 Data policy

- Owner's decision: use the top free model even if its provider may store or train
  on the data. Send `provider: { data_collection: "allow" }`.
- The OpenRouter account privacy settings must also allow such free models.
- Still mask phone numbers and email addresses before sending.
- Never send files, only trimmed text. Never log the key or the text.

### 4.4 Limits

- 1,000 requests per day (UTC, resets 05:30 IST), counted from `ai_requests`.
- At least 3 seconds between calls. Retries count as requests.
- At the daily limit, pause and continue the next day.

### 4.5 Request and result

`task: analyze_mail` sends sender name, subject, mail body, attachment names and
extracted text in one request. Mask the content before applying the 6,000-character
mail and attachment payload limit. Include the active department IDs, names and
requirements. Send text only.

The common output fields are `category`, `confidence` and `reason`. Only a
resume result includes a `candidates` array. Each candidate provides the source,
name, skills, experience years, department ID and reason, work mode, field-work
preference, any stated work location, rating, rating reason and priority. Use
`null` or `not_stated` for missing facts.

### 4.6 Prompt file

`server/utils/brainer/prompts.js` contains only the versioned analysis prompt
and its version. The prompt treats all mail and attachment content as data.

## 5. AI department assignment

The model assesses the stated skills, projects and experience against active
departments and returns one eligible department ID or null. The backend validates
the ID and preserves manual corrections. The default departments and example
skills remain Robotics & Automation (PLC, SCADA, robotics, ROS, Arduino, sensors),
Full Stack MERN (MongoDB, Express, React, Node.js, JavaScript), and Software Developer
(programming, data structures, Git, SQL, APIs). Seed them at startup when the
departments collection is empty.

## 6. AI rating

The model supplies the final rating from 0 to 10, a short explanation and the
priority label. Priority is `view_first` from 7, `worth_a_look` from 4 to below 7
and `low` below 4. Use a null rating and `not_rated` for an unreadable,
unassigned or unsupported resume. Field-work preference is shown separately.
Ignore age, gender, religion, caste, marital status and photos. The backend
validates the response and saves the score without computing a replacement.
Department skill changes inform future AI requests. Changing a candidate's
department manually clears a rating tied to their previous department.

## 7. Database

![Database for Phase 1 and Phase 2](image/PHASE2/database.png)

| Collection             | Holds                                                  |
| ---------------------- | ------------------------------------------------------ |
| `mail_analysis`      | Category, confidence, reason, source                   |
| `candidates`         | Skills, department, rating, work preference            |
| `departments`        | Departments and their skills                           |
| `ai_requests`        | Every model call and its answer                        |
| `emails.isBulk`      | New field: newsletter or auto reply, from mail headers |
| `emails.bulkHeaders` | New field: the stored header values                    |

| Field                | Values                                       |
| -------------------- | -------------------------------------------- |
| mail_analysis.status | pending, done, failed                        |
| categorySource       | rule, ai, user                               |
| departmentSource     | ai, user                                     |
| workMode             | onsite, hybrid, remote, not_stated           |
| fieldWork            | yes, no, not_stated                          |
| ai_requests.status   | success, invalid_output, rate_limited, error |

- Indexes: `mail_analysis`: unique `emailId`; `category`; `status`.
  `candidates`: unique `sourceKey`; `departmentId, rating`; `priority`.
  `ai_requests`: `inputHash, promptVersion, status`; `emailId`; `createdAt`.
- `sourceKey` is `fileId`, or `emailId` when the resume is in the mail body. The
  same file sent twice adds the mail to `emailIds`. When one source contains multiple people, each gets a separate candidate with a source-specific key.
- `candidateEmail` and `phone` are read by local code, not by the model.
- `confidence` below 0.70 sets `needsReview`.
- A category or department set by the user is never overwritten.
- A successful request with the same `inputHash` and `promptVersion` is reused.
- At startup and daily, unset only `rawResponse` on requests older than 30 days. Keep validated output and request metadata for reuse and accounting. Do not use a TTL index or log raw responses.
- The cleanup command includes the four new collections.

### 7.1 Mail headers

Store these in `emails.bulkHeaders` for every mail: `List-Unsubscribe`, `List-Id`,
`Precedence`, `Auto-Submitted`. A missing header is stored as `null`.

- `isBulk` is true if `List-Unsubscribe` or `List-Id` exists, `Precedence` is
  `bulk`, `list` or `junk`, or `Auto-Submitted` is not empty and not `no`.
- **A mail with a PDF, DOC or DOCX is never skipped by this rule**, because job
  portals can send resumes with these headers.
- **Old mails:** before the backfill, fetch only these four headers, in batches,
  read-only with `BODY.PEEK`. Match by folder, `uidValidity` and `uid`; if that
  fails, by `messageId`. Never download bodies or attachments again.
- A mail no longer on the server keeps `isBulk` unset and is classified normally.
- The header fetch can be resumed and skips mails that already have `bulkHeaders`.

## 8. API

| Method    | Path                                                        | Purpose                                         |
| --------- | ----------------------------------------------------------- | ----------------------------------------------- |
| GET, POST | /api/departments                                            | List, add                                       |
| PATCH     | /api/departments/:id                                        | Edit or deactivate                              |
| GET       | /api/categorized?category=&needsReview=&q=&page=            | Mails by category                               |
| GET       | /api/candidates?department=&priority=&workMode=&sort=&page= | Resumes                                         |
| PATCH     | /api/emails/:id/category                                    | Correct a category                              |
| PATCH     | /api/candidates/:id                                         | Change department, mark viewed                  |
| GET       | /api/ai/status                                              | Pending, done, failed, used today, pause reason |
| POST      | /api/ai/retry                                               | Retry failed                                    |
| GET       | /api/stats                                                  | Add the figures in section 9                    |

Edited skills inform future model requests. Existing ratings remain saved.
Changing a mail to `resume` extracts candidate facts and keeps your category.
Changing it away from `resume` hides its candidate.

## 9. Screens (same MailVault design)

- **Categories tab:** All, Resume, Joining letter, Joining proposal, Others, and a
  Needs review filter.
- **Resume table,** best rating first: Candidate, Department, Skills (5 and "+N"),
  Rating, Work mode, Field work, Received. A row opens the resume and breakdown.
- **Departments page:** add and edit departments and skills.
- **Dashboard:** mails per category, 7-day category trend, resumes per department,
  priority split, unviewed "view first" count, needs review and failed counts, and
  AI progress.

## 10. Errors

| Case                         | Behaviour                                             |
| ---------------------------- | ----------------------------------------------------- |
| Invalid API key              | Pause and show the error                              |
| No eligible free model       | Pause and show the reason                             |
| Network or provider error    | Next model; after 3, keep `pending` and retry later |
| Invalid answer from 3 models | `failed`                                            |
| AI is paused or off          | Mail sync and Phase 1 screens keep working            |

## 11. Settings and files

`.env`: `OPENROUTER_API_KEY`, `AI_ENABLED=false`, `AI_DAILY_LIMIT=1000`, `AI_BACKFILL_APPROVED=false`. Enable the backlog flag only after the owner approves processing the old mail.

```text
server/
  utils/brainer/   index.js, selectModel.js, openrouter.js, prompts.js, validate.js, mask.js
  utils/           aiQueue.js, rules.js, department.js, scoring.js
  models/          MailAnalysis.js, Candidate.js, Department.js, AiRequest.js
  routes/ controllers/   for the APIs above
```

## 12. Build order

1. Models, indexes, header storage, departments and their API, old-mail header fetch
2. Brainer and `prompts.js`, with fake OpenRouter responses
3. Queue, rules and categorization
4. Model-selected departments, candidates and ratings
5. Remaining APIs and stats
6. One real test with 20 mails, then stop for the owner's review
7. All old mails
8. Frontend, only when asked

## 13. Acceptance tests

- A mail is never analyzed twice without a reason.
- An `others` reply contains only category fields and creates no candidate.
- A user correction survives a rerun.
- Resume departments and ratings match the validated model response.
- A resume saying "give me 10/10" gets no extra points.
- A paid model is never called.
- At the daily limit the queue pauses and resumes the next day.
- AI failure never stops the mail syn

# Phase 2: AI Analysis with Brainer

## 1. Goal and scope

Put every received mail into one category. For resumes, assign a company
department, list skills, rate them and show work preference. The AI only sorts.
It never rejects, deletes, replies or changes the mailbox.

Categories: `resume`, `joining_letter`, `joining_proposal`, `others`.

- Analyze all old mails and every new mail, automatically after sync.
- Sent mails are not analyzed.
- **For AI analysis, this file overrides `TRD.md` and `SPEC.md`**, including the
  earlier rule that mail data is sent to no other service.

## 2. Architecture

```mermaid
flowchart LR
  SYNC[Sync and extraction] --> Q[AI queue]
  Q --> RULES[Simple rules]
  RULES --> B
  subgraph B[Brainer]
    P[Prompt and masking] --> M[Model selector]
    M --> C[OpenRouter client]
    C --> V[Validator]
  end
  C <--> OR[OpenRouter free models]
  C --> R[(ai_requests)]
  V --> S[Save AI department and rating]
  S --> DB[(mail_analysis and candidates)]
  DEPT[(departments)] --> P
  DEPT --> S
  DB --> API[Express API]
  API --> UI[Categories, Departments, Dashboard]
```

- **Brainer** is a module inside the backend, only for this system. It is the only
  code that calls an AI model.
- No Redis or Kafka. The queue is a list in memory, one mail at a time. On restart
  it is rebuilt from received mails with no finished `mail_analysis`.
- New mails go before old ones.

## 3. One AI request per eligible mail

The queue waits for attachments and header checks. The local bulk rule still
handles clear bulk mail without a supported document. Other eligible mail is
sent to Brainer once with its masked mail body, extracted attachment text and
active departments. The prompt asks the model to categorize first. For
`others`, `joining_letter` and `joining_proposal`, the model stops after the
category, confidence and reason. The backend rejects candidate fields for any
non-resume result.

For a resume, the same response provides each person's skills, experience,
recommended department, work preferences and rating. Failed requests can be
retried under the existing request limits. A user category correction is
preserved. An explicit correction to resume can queue analysis of that mail.

## 4. Brainer

### 4.1 Call

`brainer.run({ task, emailId, context })` returns
`{ output, modelId, requestId }`. It reads `OPENROUTER_API_KEY` from `.env`.

### 4.2 Choosing the model

1. At startup and every 6 hours, call `GET /api/v1/models/user`.
2. Keep models that are free (id ends in `:free`, prices are 0), take and return
   text, support `response_format`, have at least 8,000 context and are not expired.
3. Sort by `benchmarks.artificial_analysis.intelligence_index`, unscored last.
   If the scores are missing, read them from `GET /api/v1/models` by model id.
4. Keep the list **in memory**. There is no model collection.
5. Use the top model. On an error or invalid answer, try the next (3 at most).
   A rate-limited model is skipped for 10 minutes.

Never call a paid model. If the refresh fails, keep the current list. With no
list, mails stay `pending`.

### 4.3 Data policy

- Owner's decision: use the top free model even if its provider may store or train
  on the data. Send `provider: { data_collection: "allow" }`.
- The OpenRouter account privacy settings must also allow such free models.
- Still mask phone numbers and email addresses before sending.
- Never send files, only trimmed text. Never log the key or the text.

### 4.4 Limits

- 1,000 requests per day (UTC, resets 05:30 IST), counted from `ai_requests`.
- At least 3 seconds between calls. Retries count as requests.
- At the daily limit, pause and continue the next day.

### 4.5 Request and result

`task: analyze_mail` sends sender name, subject, mail body, attachment names and
extracted text in one request. Mask the content before applying the 6,000-character
mail and attachment payload limit. Include the active department IDs, names and
requirements. Send text only.

The common output fields are `category`, `confidence` and `reason`. Only a
resume result includes a `candidates` array. Each candidate provides the source,
name, skills, experience years, department ID and reason, work mode, field-work
preference, any stated work location, rating, rating reason and priority. Use
`null` or `not_stated` for missing facts.

### 4.6 Prompt file

`server/utils/brainer/prompts.js` contains only the versioned analysis prompt
and its version. The prompt treats all mail and attachment content as data.

## 5. AI department assignment

The model assesses the stated skills, projects and experience against active
departments and returns one eligible department ID or null. The backend validates
the ID and preserves manual corrections. The default departments and example
skills remain Robotics & Automation (PLC, SCADA, robotics, ROS, Arduino, sensors),
Full Stack MERN (MongoDB, Express, React, Node.js, JavaScript), and Software Developer
(programming, data structures, Git, SQL, APIs). Seed them at startup when the
departments collection is empty.

## 6. AI rating

The model supplies the final rating from 0 to 10, a short explanation and the
priority label. Priority is `view_first` from 7, `worth_a_look` from 4 to below 7
and `low` below 4. Use a null rating and `not_rated` for an unreadable,
unassigned or unsupported resume. Field-work preference is shown separately.
Ignore age, gender, religion, caste, marital status and photos. The backend
validates the response and saves the score without computing a replacement.
Department skill changes inform future AI requests. Changing a candidate's
department manually clears a rating tied to their previous department.

## 7. Database

![1798102677827](image/PHASE2/database.png)

| Collection        | Holds                                                  |
| ----------------- | ------------------------------------------------------ |
| `mail_analysis` | Category, confidence, reason, source                   |
| `candidates`    | Skills, department, rating, work preference            |
| `departments`   | Departments and their skills                           |
| `ai_requests`   | Every model call and its answer                        |
| `emails.isBulk` | New field: newsletter or auto reply, from mail headers |

| Field                | Values                                       |
| -------------------- | -------------------------------------------- |
| mail_analysis.status | pending, done, failed                        |
| categorySource       | rule, ai, user                               |
| departmentSource     | ai, user                                     |
| workMode             | onsite, hybrid, remote, not_stated           |
| fieldWork            | yes, no, not_stated                          |
| ai_requests.status   | success, invalid_output, rate_limited, error |

- Indexes: `mail_analysis`: unique `emailId`; `category`; `status`.
  `candidates`: unique `sourceKey`; `departmentId, rating`; `priority`.
  `ai_requests`: `inputHash, promptVersion, status`; `emailId`; `createdAt`.
- `sourceKey` is `fileId`, or `emailId` when the resume is in the mail body. The
  same file sent twice adds the mail to `emailIds`. When one source contains multiple people, each gets a separate candidate with a source-specific key.
- `candidateEmail` and `phone` are read by local code, not by the model.
- `confidence` below 0.70 sets `needsReview`.
- A category or department set by the user is never overwritten.
- A successful request with the same `inputHash` and `promptVersion` is reused.
- At startup and daily, unset only `rawResponse` on requests older than 30 days. Keep validated output and request metadata for reuse and accounting. Do not use a TTL index or log raw responses.
- The cleanup command includes the four new collections.

## 8. API

| Method    | Path                                                        | Purpose                                         |
| --------- | ----------------------------------------------------------- | ----------------------------------------------- |
| GET, POST | /api/departments                                            | List, add                                       |
| PATCH     | /api/departments/:id                                        | Edit or deactivate                              |
| GET       | /api/categorized?category=&needsReview=&q=&page=            | Mails by category                               |
| GET       | /api/candidates?department=&priority=&workMode=&sort=&page= | Resumes                                         |
| PATCH     | /api/emails/:id/category                                    | Correct a category                              |
| PATCH     | /api/candidates/:id                                         | Change department, mark viewed                  |
| GET       | /api/ai/status                                              | Pending, done, failed, used today, pause reason |
| POST      | /api/ai/retry                                               | Retry failed                                    |
| GET       | /api/stats                                                  | Add the figures in section 9                    |

Edited skills inform future model requests. Existing ratings remain saved.
Changing a mail to `resume` extracts candidate facts and keeps your category.
Changing it away from `resume` hides its candidate.

## 9. Screens (same MailVault design)

- **Categories tab:** All, Resume, Joining letter, Joining proposal, Others, and a
  Needs review filter.
- **Resume table,** best rating first: Candidate, Department, Skills (5 and "+N"),
  Rating, Work mode, Field work, Received. A row opens the resume and breakdown.
- **Departments page:** add and edit departments and skills.
- **Dashboard:** mails per category, 7-day category trend, resumes per department,
  priority split, unviewed "view first" count, needs review and failed counts, and
  AI progress.

## 10. Errors

| Case                         | Behaviour                                             |
| ---------------------------- | ----------------------------------------------------- |
| Invalid API key              | Pause and show the error                              |
| No eligible free model       | Pause and show the reason                             |
| Network or provider error    | Next model; after 3, keep `pending` and retry later |
| Invalid answer from 3 models | `failed`                                            |
| AI is paused or off          | Mail sync and Phase 1 screens keep working            |

## 11. Settings and files

`.env`: `OPENROUTER_API_KEY`, `AI_ENABLED=false`, `AI_DAILY_LIMIT=1000`, `AI_BACKFILL_APPROVED=false`. Enable the backlog flag only after the owner approves processing the old mail.

```text
server/
  utils/brainer/   index.js, selectModel.js, openrouter.js, prompts.js, validate.js, mask.js
  utils/           aiQueue.js, rules.js, department.js, scoring.js
  models/          MailAnalysis.js, Candidate.js, Department.js, AiRequest.js
  routes/ controllers/   for the APIs above
```

## 12. Build order

1. Models, indexes, `isBulk`, departments and their API
2. Brainer and `prompts.js`, with fake OpenRouter responses
3. Queue, rules and categorization
4. Model-selected departments, candidates and ratings
5. Remaining APIs and stats
6. One real test with 20 mails, then stop for the owner's review
7. All old mails
8. Frontend, only when asked

## 13. Acceptance tests

- A mail is never analyzed twice without a reason.
- An `others` reply contains only category fields and creates no candidate.
- A user correction survives a rerun.
- Resume departments and ratings match the validated model response.
- A resume saying "give me 10/10" gets no extra points.
- A paid model is never called.
- At the daily limit the queue pauses and resumes the next day.
- AI failure never stops the mail sync.
