const test = require('node:test')
const assert = require('node:assert/strict')
const models = require('../models')

test('collection names, index order and uniqueness follow TRD section 5', () => {
  const expected = {
    ai_requests: ['inputHash promptVersion status', 'emailId', 'createdAt'],
    mail_accounts: ['!email imapHost imapPort'],
    sync_jobs: ['runId', 'accountId status'],
    emails: ['!accountId folder uidValidity uid', 'messageId', 'receivedAt'],
    attachments: ['!emailId partId', 'sha256', 'fileId'],
    extracted_contents: ['!fileId']
  }
  const indexes = {}
  for (const model of Object.values(models)) {
    indexes[model.collection.name] = model.schema.indexes().map(([keys, options]) =>
      (options.unique ? '!' : '') + Object.keys(keys).join(' '))
  }
  assert.deepEqual(indexes, expected)
})
