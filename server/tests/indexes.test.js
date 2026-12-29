import test from 'node:test'
import assert from 'node:assert/strict'
import models from '../src/config/models.js'

test('collection names, index order, uniqueness and session expiry follow the database schema', () => {
  const expected = {
    departments: ['!name'],
    mail_analysis: ['!emailId', 'category', 'status'],
    candidates: ['!sourceKey', 'departmentId resumeProfile.overallScore', 'priority'],
    resume_documents: ['!accountId fileId'],
    ai_requests: ['inputHash promptVersion status', 'emailId', 'createdAt', 'createdAt AI_LIMIT_EXCEED'],
    mail_accounts: ['!email imapHost imapPort'],
    sync_jobs: ['runId', 'accountId status'],
    emails: ['!accountId folder uidValidity uid', 'messageId', 'receivedAt'],
    attachments: ['!emailId partId', 'sha256', 'fileId'],
    extracted_contents: ['!fileId'],
    app_owners: ['!slot'],
    app_sessions: ['expiresAt'],
  }
  const indexes = {}
  for (const model of Object.values(models)) {
    indexes[model.collection.name] = model.schema.indexes().map(([keys, options]) =>
      (options.unique ? '!' : '') + Object.keys(keys).join(' '))
  }
  assert.deepEqual(indexes, expected)
  const [[, sessionIndexOptions]] = models.AppSession.schema.indexes()
  assert.equal(sessionIndexOptions.expireAfterSeconds, 0)
})
