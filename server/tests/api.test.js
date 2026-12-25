import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { Buffer } from 'node:buffer'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import { createApp } from '../src/scripts/server.js'
import { createQueue } from '../src/modules/attachment/extraction-queue.service.js'
import { prepareStorage, filePath } from '../src/modules/attachment/storage.service.js'
import { MailAccount, Email, Attachment, ExtractedContent, SyncJob } from '../src/config/models.js'
import { cleanup } from '../src/scripts/cleanup.js'

const { MongoMemoryServer } = mongoMemoryServer

test('mail library, raw files, retries and confirmed local cleanup', { timeout: 120000 }, async t => {
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mail-api-'))
  t.after(async () => {
    await mongoose.disconnect()
    await db.stop()
    await fs.rm(root, { recursive: true, force: true })
  })
  await mongoose.connect(db.getUri())
  await prepareStorage(root)
  const config = { mailUser: 'reader@example.org', storagePath: root, ocrEnabled: true }
  let reads = 0
  config.queue = createQueue(config, async () => {
    reads++
    return { result: { text: 'Sample', charCount: 6, method: 'ocr', ocrConfidence: 49 } }
  })
  t.after(() => config.queue.stop())
  const bytes = Buffer.from('%PDF-1.4\nexample\n%%EOF')
  let downloads = 0
  let extraPart = false
  let state = 'connected'
  const services = {
    isReachable: async () => state !== 'OFFLINE',
    databaseAvailable: async () => state !== 'DB_UNAVAILABLE',
    verifyLogin: async () => state,
    createClient: () => ({
      connect() {}, close() {},
      async mailboxOpen(folder, options) {
        assert.equal(folder, 'INBOX')
        assert.equal(options.readOnly, true)
        return { readOnly: true, uidValidity: 7 }
      },
      async fetchOne(uid, query, options) {
        assert.equal(uid, 26)
        assert.equal(query.bodyStructure, true)
        assert.equal(options.uid, true)
        const ids = extraPart ? ['2', '3'] : ['2']
        return { bodyStructure: { childNodes: ids.map(part => ({ part, type: 'application/pdf', disposition: 'attachment' })) } }
      },
      async download(uid, partId, options) {
        assert.equal(uid, '26')
        assert.equal(partId, '2')
        assert.equal(options.uid, true)
        downloads++
        return { content: Readable.from([bytes]) }
      }
    })
  }
  const server = createApp('http://localhost:5173', config, services).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/api'
  async function request(route, expected = 200, code, options) {
    const response = await fetch(url + route, options)
    assert.equal(response.status, expected, route)
    const body = await response.json()
    if (code) {
      assert.deepEqual(Object.keys(body), ['error'])
      assert.equal(body.error.code, code)
      assert.ok(body.error.message)
    }
    return body
  }
  const post = { method: 'POST' }
  assert.deepEqual(await request('/emails'), { page: 1, total: 0, items: [], folderCounts: { all: 0, inbox: 0, sent: 0 } })
  const account = await MailAccount.create({ email: config.mailUser, connectionStatus: 'connected' })
  const mail = { accountId: account.id, folder: 'INBOX', uidValidity: '7', direction: 'received',
    fromEmail: 'sender@example.org', bodyText: '<script>plain text</script>', hasAttachments: true }
  const messages = await Email.insertMany(Array.from({ length: 26 }, (_, i) => ({
    ...mail, uid: i + 1, receivedAt: new Date(Date.UTC(2026, 0, i + 1)), subject: 'Mail ' + i,
    processingStatus: i === 25 ? 'failed' : 'done'
  })))
  const parts = await Attachment.insertMany(messages.map(m => ({
    emailId: m.id, partId: '2', uid: m.uid, originalName: 'cv.pdf', extension: 'pdf',
    downloadStatus: m.uid === 26 ? 'failed' : 'rejected', downloadError: 'test reason'
  })))
  const last = messages[25]
  const id = parts[25].id
  const firstPage = await request('/emails')
  assert.equal(firstPage.total, 26)
  assert.equal(firstPage.items.length, 25)
  assert.equal(firstPage.items[0].id, last.id)
  assert.equal((await request('/emails?page=2')).items.length, 1)
  assert.equal((await request('/emails?from=2026-01-26&to=2026-01-26')).total, 1)
  const details = await request('/emails/' + last.id)
  assert.equal(details.bodyText, mail.bodyText)
  assert.equal(details.attachments[0].id, id)
  const list = await request('/attachments')
  assert.equal(list.page, 1)
  assert.equal(list.total, 26)
  assert.equal(list.items.length, 25)
  assert.equal(list.items[0].from, mail.fromEmail)
  assert.equal(list.items[0].id, id)
  assert.equal((await request('/attachments?page=2')).items.length, 1)
  for (const route of ['/emails/no', '/attachments/xx', '/files/..%2F.env', '/emails?page=0',
    '/attachments?page=1.5', '/emails?page=1&page=2', '/emails?from=bad&to=bad']) {
    await request(route, 400, 'INVALID_INPUT')
  }
  await request('/sync', 400, 'INVALID_INPUT', { ...post, headers: { 'content-type': 'application/json' }, body: '{' })
  await request('/emails/' + account.id, 404, 'NOT_FOUND')
  await request('/attachments/' + account.id, 404, 'NOT_FOUND')
  await request('/attachments/' + parts[0].id + '/retry', 400, 'INVALID_INPUT', post)
  const retry = '/attachments/' + id + '/retry'
  for (const [error, status] of [['OFFLINE', 503], ['DB_UNAVAILABLE', 503], ['WRONG_CREDENTIALS', 401], ['CONNECTION_LIMIT', 429], ['INTERNAL', 500]]) {
    state = error
    await request(retry, status, error, post)
  }
  state = 'connected'
  const downloaded = await request(retry, 202, null, post)
  assert.deepEqual(Object.keys(downloaded).sort(), ['downloadStatus', 'extractionStatus', 'id'])
  assert.equal(downloaded.id, id)
  assert.equal(downloaded.downloadStatus, 'done')
  assert.ok(['not_extracted', 'extracted'].includes(downloaded.extractionStatus))
  await config.queue.idle()
  assert.equal((await Email.findById(last.id)).processingStatus, 'done')
  const part = await request('/attachments/' + id)
  assert.equal(part.text, 'Sample')
  assert.equal(part.lowConfidence, true)
  assert.equal(part.ocrConfidence, 49)
  const file = '/files/' + part.fileId
  const response = await fetch(url + file)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /application\/pdf/)
  assert.equal(response.headers.get('content-disposition'), 'inline; filename="file.pdf"')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('accept-ranges'), null)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
  await request(retry, 400, 'INVALID_INPUT', post)
  await ExtractedContent.deleteMany({ fileId: part.fileId })
  await Attachment.updateOne({ _id: id }, { extractionStatus: 'failed' })
  state = 'OFFLINE'
  assert.deepEqual(await request(retry, 202, null, post), {
    id, fileId: part.fileId, extractionStatus: 'not_extracted',
  })
  await config.queue.idle()
  assert.equal(reads, 2)
  assert.equal(downloads, 1)
  const stored = filePath(root, part.fileId, 'pdf')
  await fs.unlink(stored)
  await request(file, 404, 'NOT_FOUND')
  await fs.writeFile(stored, bytes)
  state = 'connected'
  extraPart = true
  await Email.updateOne({ _id: last.id }, { processingStatus: 'failed' })
  await Attachment.updateOne({ _id: id }, { downloadStatus: 'failed' })
  await request(retry, 202, null, post)
  assert.equal((await Email.findById(last.id)).processingStatus, 'failed')
  await config.queue.idle()
  const originalUser = config.mailUser
  config.mailUser = 'other@example.org'
  await request(file, 404, 'NOT_FOUND')
  await request('/attachments/' + id, 404, 'NOT_FOUND')
  await request('/emails/' + last.id, 404, 'NOT_FOUND')
  config.mailUser = originalUser
  await fs.writeFile(path.join(root, 'personal.txt'), 'keep')
  assert.equal(await cleanup(root, () => 'no'), false)
  assert.equal(await Email.countDocuments(), 26)
  assert.equal(await cleanup(root, (preview, phrase) => {
    assert.equal(preview.files, 2)
    return phrase
  }), true)
  for (const model of [MailAccount, Email, Attachment, ExtractedContent, SyncJob]) assert.equal(await model.countDocuments(), 0)
  assert.equal(await fs.readFile(path.join(root, 'personal.txt'), 'utf8'), 'keep')
  await assert.rejects(fs.access(stored), { code: 'ENOENT' })
})
