import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { once } from 'node:events'
import { readConfig } from '../src/config/env.js'
import { connectDatabase } from '../src/config/db.js'
import { createApp } from '../src/scripts/server.js'
import { MailAccount, Email, Attachment, SyncJob, ExtractedContent } from '../src/config/models.js'

const env = { MONGODB_URI: 'mongodb://127.0.0.1/test', MAIL_USER: 'test@example.org', MAIL_PASSWORD: 'fixture', IMAP_HOST: 'imap.hostinger.com' }

test('configuration rejects missing settings and invalid overrides', () => {
  for (const key of Object.keys(env)) {
    assert.throws(() => readConfig({ ...env, [key]: '' }), new RegExp(key))
  }
  for (const override of [{ PORT: '65536' }, { FRONTEND_ORIGIN: '*' }, { OCR_ENABLED: 'yes' }]) {
    assert.throws(() => readConfig({ ...env, ...override }))
  }
  assert.equal(readConfig(env).host, '127.0.0.1')
  assert.equal(readConfig(env).port, 5000)
  assert.equal(readConfig(env).storagePath, path.resolve(import.meta.dirname, '..', 'Storage'))
  assert.equal(readConfig({ ...env, STORAGE_PATH: 'fixture-storage' }).storagePath,
    path.resolve(import.meta.dirname, '..', 'fixture-storage'))
  const render = readConfig({ ...env, HOST: '0.0.0.0', PORT: '10000' })
  assert.equal(render.host, '0.0.0.0')
  assert.equal(render.port, 10000)
  assert.equal(readConfig(env).ocrEnabled, true)
  assert.equal(readConfig({ ...env, SYNC_SENT_ENABLED: 'false' }).syncSentEnabled, false)
})

test('only the configured browser origin receives CORS permission', async t => {
  const { origin } = readConfig(env)
  const server = createApp(origin).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  for (const candidate of [origin, 'https://example.org']) {
    const response = await fetch('http://127.0.0.1:' + server.address().port, { headers: { origin: candidate } })
    assert.equal(response.headers.get('access-control-allow-origin'), candidate === origin ? origin : null)
  }
})

test('model defaults and invalid field values', async () => {
  const account = new MailAccount({ email: 'TEST@example.org', connectionStatus: 'connected' })
  await account.validate()
  assert.equal(account.email, 'test@example.org')
  const email = new Email({ accountId: account.id, uid: 1, uidValidity: '9', folder: 'INBOX', direction: 'received', receivedAt: new Date() })
  await email.validate()
  assert.equal(email.processingStatus, 'pending')
  assert.equal(email.messageId, '')
  const file = new Attachment({ emailId: email.id, uid: 1, partId: '2' })
  await file.validate()
  assert.equal(file.extractionStatus, 'not_extracted')
  for (const [doc, key] of [[account, 'connectionStatus'], [email, 'processingStatus'], [file, 'downloadStatus'], [file, 'extractionStatus'], [new SyncJob(), 'status'], [new ExtractedContent(), 'method']]) {
    doc[key] = 'invalid'
    await assert.rejects(doc.validate(), error => Boolean(error.errors[key]))
  }
})

test('database outage has a bounded, sanitized startup error', async () => {
  await assert.rejects(connectDatabase('mongodb://127.0.0.1:1/test', 250), { message: 'DB_UNAVAILABLE' })
})
