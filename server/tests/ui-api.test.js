import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import { createApp } from '../src/scripts/server.js'
import { MailAccount, Email, Attachment, ExtractedContent, SyncJob } from '../src/config/models.js'
import { kolkataDate, parseRange } from '../src/utils/dates.js'

const { MongoMemoryServer } = mongoMemoryServer

test('F0 MailVault UI API', { timeout: 120000 }, async t => {
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => { await mongoose.disconnect(); await db.stop() })
  await mongoose.connect(db.getUri())
  const storagePath = await fs.mkdtemp(path.join(os.tmpdir(), 'mail-ui-'))
  t.after(() => fs.rm(storagePath, { recursive: true, force: true }))
  const config = { storagePath, mailUser: 'reader@example.invalid', syncSentEnabled: false }
  const now = new Date()
  const today = kolkataDate(now)
  const range = parseRange({ from: today, to: today })
  const previous = new Date(+range.dateFrom - 1)
  const fetched = []
  const services = {
    isReachable: async () => true, databaseAvailable: async () => true, verifyLogin: async () => 'connected',
    createClient: () => ({
      connect() {}, close() {},
      async mailboxOpen(folder, options) {
        assert.equal(options.readOnly, true)
        return { uidValidity: 7, readOnly: true }
      },
      async search() { return [1, 2, 3, 4, 5] },
      async fetchAll(ids) {
        return ids.split(',').map(Number).map(uid => ({ uid, internalDate: uid === 3 ? previous : now }))
      },
      async fetchOne(uid, query) {
        assert.equal(query.flags, true)
        fetched.push(uid)
        return { flags: new Set(uid === 5 ? ['\\Seen'] : []), internalDate: now, envelope: { subject: 'Retried' } }
      }
    })
  }
  const server = createApp('http://localhost:5173', config, services).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  async function api(route, status = 200, body) {
    const response = await fetch(url + route, body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    } : {})
    const result = await response.json()
    assert.equal(response.status, status, JSON.stringify(result))
    return result
  }
  const empty = await api('/api/stats')
  assert.equal(empty.perDay.length, 7)
  assert.ok(empty.perDay.every(day => day.files === 0 && day.mails === 0))
  assert.deepEqual(empty.folderCounts, { all: 0, inbox: 0, sent: 0 })
  assert.deepEqual(empty.extraction, { direct: 0, ocr: 0, queued: 0, failed: 0 })
  assert.deepEqual(empty.analysis.categoryCounts, { resume: 0, others: 0 })
  assert.deepEqual(empty.analysis.byDepartment, [])
  assert.equal(empty.analysis.ai.enabled, false)
  assert.equal(empty.analysis.ai.pauseReason, 'AI_DISABLED')
  assert.deepEqual(await api('/api/sync/paused'), { items: [] })
  const account = await MailAccount.create({ email: config.mailUser, connectionStatus: 'connected' })
  const other = await MailAccount.create({ email: 'other@example.invalid', connectionStatus: 'connected' })
  const base = { accountId: account.id, folder: 'INBOX', uidValidity: '7', receivedAt: now,
    hasAttachments: true, direction: 'received', processingStatus: 'done', subject: 'Report [A]+.' }
  const [first, second, old, failed, external] = await Email.insertMany([
    { ...base, uid: 1, fromName: 'Test Name', messageId: '<one@local>', bodyText: 'plain' },
    { ...base, uid: 1, folder: 'Sent', direction: 'sent', wasUnread: false, fromEmail: 'other+tag@example.org' },
    { ...base, uid: 3, receivedAt: previous, wasUnread: true },
    { ...base, uid: 4, processingStatus: 'failed', failureStage: 'mail', receivedAt: range.dateFrom, subject: 'Broken' },
    { ...base, uid: 1, accountId: other.id }
  ])
  const combined = await Email.create({ ...base, uid: 6, processingStatus: 'failed', failureStage: 'attachment' })
  const key = letter => 'file_' + letter.repeat(64)
  for (const [hash, ext] of [['a', 'pdf'], ['b', 'docx'], ['c', 'pdf'], ['d', 'doc']]) {
    const dir = path.join(storagePath, key(hash))
    await fs.mkdir(dir)
    await fs.copyFile(path.join(import.meta.dirname, 'fixtures', ext === 'docx' ? 'sample.docx' : 'mixed.pdf'), path.join(dir, 'file.' + ext))
    await fs.writeFile(path.join(dir, 'metadata.json'), JSON.stringify({ fileId: key(hash), sha256: hash.repeat(64) }))
  }
  const part = (mail, id, hash, extra) => ({
    emailId: mail.id, uid: mail.uid, partId: id, fileId: key(hash), sha256: hash.repeat(64),
    originalName: 'report.pdf', extension: 'pdf', downloadStatus: 'done', extractionStatus: 'extracted', ...extra
  })
  const [shared] = await Attachment.insertMany([
    part(first, '1', 'a'), part(first, '2', 'a'), part(second, '1', 'a'), part(external, '1', 'a'),
    part(first, '3', 'b', { extension: 'docx' }),
    part(second, '2', 'c', { extractionStatus: 'failed', extractionError: 'Locked' }),
    part(old, '1', 'c', { extractionStatus: 'failed', extractionError: 'Locked' }),
    part(old, '2', 'd', { extension: 'doc', extractionStatus: 'not_extracted' }),
    { emailId: combined.id, uid: 6, partId: '1', downloadStatus: 'failed', downloadError: 'Interrupted' },
    { emailId: second.id, uid: 1, partId: '3', downloadStatus: 'failed', downloadError: 'Missing' },
    { emailId: old.id, uid: 3, partId: '3', downloadStatus: 'rejected' }
  ])
  await ExtractedContent.insertMany([{ fileId: key('a'), method: 'ocr' }, { fileId: key('b'), method: 'docx_text' }])

  await t.test('literal search, scoped counts, files and original flags', async () => {
    const list = await api('/api/emails?folder=inbox&q=%5Ba%5D%2B.&from=' + today + '&to=' + today)
    assert.deepEqual(list.folderCounts, { all: 3, inbox: 2, sent: 1 })
    assert.equal(list.total, 2)
    const row = list.items.find(mail => mail.id === first.id)
    assert.deepEqual(row.fileCounts, { pdf: 2, doc: 0, docx: 1 })
    assert.equal(row.wasUnread, null)
    assert.equal(list.page, 1)
    assert.equal(row.folderPath, 'INBOX')
    assert.equal(Object.hasOwn(row, 'bodyText'), false)
    for (const term of ['test name', 'one@local', 'other+tag']) {
      assert.equal((await api('/api/emails?q=' + encodeURIComponent(term))).total, 1)
    }
    assert.equal((await api('/api/emails?q=.*')).total, 0)
    await api('/api/emails?folder=trash', 400)
    await api('/api/emails?q=a&q=b', 400)
    assert.deepEqual(await api('/api/emails?from=' + today, 400), {
      error: { code: 'INVALID_INPUT', message: 'Provide valid from and to dates' },
    })
    assert.equal((await api('/api/emails/' + external.id, 404)).error.code, 'NOT_FOUND')
    const detail = await api('/api/emails/' + first.id)
    assert.equal(detail.messageId, '<one@local>')
    assert.equal(detail.uidValidity, '7')
    assert.equal(detail.uid, 1)
    assert.equal(detail.processingStatus, 'done')
    assert.equal(detail.attachments.length, 3)
    assert.equal(detail.bodyText, 'plain')
    assert.equal(detail.wasUnread, null)
    assert.deepEqual(detail.references, [])
    assert.equal(Object.hasOwn(detail, 'accountId'), false)
    const file = await api('/api/attachments/' + shared.id)
    assert.equal(file.mailCount, 2)
    assert.equal(file.storagePath, 'Storage/' + key('a') + '/file.pdf')
    assert.equal(file.sha256, 'a'.repeat(64))
  })

  await t.test('paused runs include completed folders and exclude active or unrelated jobs', async () => {
    const job = { accountId: account.id, folder: 'INBOX', status: 'paused', totalFound: 10, processedCount: 3 }
    await SyncJob.insertMany([
      { ...job, runId: 'run_first', status: 'completed', processedCount: 10 },
      { ...job, runId: 'run_first', folder: 'Sent' },
      { ...job, runId: 'run_second', ...range },
      { ...job, runId: 'run_other', accountId: other.id },
      { ...job, runId: 'run_active', status: 'running' }
    ])
    const { items } = await api('/api/sync/paused')
    assert.equal(items.length, 2)
    assert.equal(items.find(row => row.runId === 'run_first').processed, 13)
    assert.equal(items.find(row => row.runId === 'run_second').to, today)
    await SyncJob.updateOne({ runId: 'run_active' }, { status: 'completed' })
  })

  await t.test('weekly counts and deduplicated attention rows, including one-day sync retry', async () => {
    const stats = await api('/api/stats')
    assert.equal(stats.accountEmail, config.mailUser)
    assert.equal(stats.savedMails, 5)
    assert.equal(stats.records, 7)
    assert.equal(stats.uniqueFiles, 4)
    assert.equal(stats.duplicates, 3)
    assert.deepEqual(stats.extraction, { direct: 1, ocr: 1, failed: 1, queued: 1 })
    assert.deepEqual(stats.perDay[6], { date: today, mails: 4, files: 5 })
    assert.deepEqual(stats.perDay[5], { date: kolkataDate(previous), mails: 1, files: 2 })
    assert.equal(stats.failedItems, 4)
    const rows = stats.needsAttention
    const merged = rows.filter(row => row.emailId === combined.id)
    assert.equal(merged.length, 1)
    assert.equal(merged[0].reason, 'Interrupted')
    assert.equal(merged[0].retry.path, '/api/sync')
    assert.equal(rows.find(row => row.type === 'extraction').storagePath, 'Storage/' + key('c') + '/file.pdf')
    assert.match(rows.find(row => row.type === 'download').retry.path, /attachments\/.+\/retry$/)
    const { retry } = rows.find(row => row.emailId === failed.id)
    assert.deepEqual(retry.body, { from: today, to: today })
    await api(retry.path, 202, retry.body)
    for (let n = 0; n < 200; n++) {
      if ((await api('/api/sync/current')).status !== 'running') break
      await wait(25)
    }
    assert.equal((await api('/api/sync/current')).status, 'completed')
    assert.deepEqual(fetched, [2, 4, 5])
    assert.equal((await Email.findById(first.id)).wasUnread, undefined)
    assert.equal((await Email.findById(failed.id)).wasUnread, true)
    assert.equal((await Email.findOne({ uid: 5 })).wasUnread, false)
    assert.equal((await api('/api/stats')).failedItems, 3)
  })
})
