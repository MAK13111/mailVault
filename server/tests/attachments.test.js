import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import { Readable } from 'node:stream'
import { Buffer } from 'node:buffer'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Email, Attachment, ExtractedContent, SyncJob } from '../src/config/models.js'
import { syncController } from '../src/modules/sync/sync.service.js'
import { prepareStorage, filePath } from '../src/modules/attachment/storage.service.js'
import { createQueue } from '../src/modules/attachment/extraction-queue.service.js'
import { setTimeout as wait } from 'node:timers/promises'
import request from 'supertest'
import { createApp } from './test-app.js'

const { MongoMemoryServer } = mongoMemoryServer

test('sync stores unique files, retries partial downloads, repairs missing bytes and pauses on disk full', async t => {
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mail-parts-'))
  t.after(async () => {
    await mongoose.disconnect()
    await db.stop()
    await fs.rm(root, { recursive: true, force: true })
  })
  await mongoose.connect(db.getUri())
  await prepareStorage(root)
  const downloads = []
  const fetched = []
  let failure = 'EIO'
  let count = 2
  const pdf = Buffer.from('%PDF-1.7\nfirst\n%%EOF')
  function part(id, name) {
    return { part: id, disposition: 'attachment', dispositionParameters: { filename: name } }
  }
  const client = {
    connect() {}, close() {},
    mailboxOpen: async () => ({ uidValidity: 1, readOnly: true }),
    search: async () => Array.from({ length: count }, (_, i) => i + 1),
    fetchAll: async list => list.split(',').map(n => ({ uid: +n, internalDate: new Date(+n) })),
    async fetchOne(uid) {
      fetched.push(uid)
      const childNodes = [part('1', uid === 1 ? '../../cv.PDF' : 'cv.pdf')]
      if (uid === 1) childNodes.push(part('2', 'cv.pdf'), part('3', 'bad.pdf'), part('4', 'photo.jpg'))
      return { internalDate: new Date(uid), envelope: { messageId: '<' + uid + '>' }, bodyStructure: { childNodes } }
    },
    async download(uid, id) {
      downloads.push(uid + '.' + id)
      async function* chunks() {
        if (failure && (id === '2' || uid === '3')) {
          yield pdf
          throw Object.assign(new Error('stream interrupted'), { code: failure })
        }
        if (id === '3') yield Buffer.from('fake')
        else if (id === '2') yield Buffer.from('%PDF-1.4\ndifferent\n%%EOF')
        else yield pdf
      }
      return { content: Readable.from(chunks()) }
    }
  }
  const queued = []
  const queue = { enqueue: id => queued.push(id) }
  const config = { mailUser: 'test@example.org', storagePath: root }
  const services = {
    isReachable: async () => true, databaseAvailable: async () => true,
    verifyLogin: async () => 'connected', createClient: () => client, delay: async () => {}
  }
  const sync = syncController({ ...config, queue }, services)
  async function run(id) {
    const result = await sync.start({ dateFrom: null, dateTo: null }, id)
    assert.equal(result.status, 'running')
    for (let i = 0; i < 300; i++) {
      const status = await sync.current()
      if (status.status !== 'running') return status
      await wait(20)
    }
    assert.fail('sync timeout')
  }
  assert.equal((await run()).failed, 1)
  assert.equal((await Email.findOne({ uid: 1 })).processingStatus, 'failed')
  assert.equal(await Attachment.countDocuments(), 4)
  assert.equal((await Attachment.findOne({ partId: '2' })).downloadStatus, 'failed')
  assert.equal((await Attachment.findOne({ partId: '3' })).downloadStatus, 'rejected')
  assert.deepEqual(await fs.readdir(path.join(root, '.tmp')), [])
  const records = await Attachment.find({ partId: '1' })
  assert.equal(records.length, 2)
  const { fileId, sha256 } = records[0]
  assert.equal(records[1].fileId, fileId)
  assert.deepEqual([...new Set(queued)], [fileId])
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(root, fileId, 'metadata.json'), 'utf8')),
    { fileId, sha256, mailId: '<1>' })
  const file = filePath(root, fileId, 'pdf')
  assert.deepEqual(await fs.readFile(file), pdf)
  failure = null
  downloads.length = 0
  assert.equal((await run()).failed, 0)
  assert.deepEqual(downloads, ['1.2'])
  assert.equal(await Email.countDocuments({ processingStatus: 'done' }), 2)
  assert.equal((await fs.readdir(root)).filter(name => name.startsWith('file_')).length, 2)
  downloads.length = fetched.length = 0
  await run()
  assert.deepEqual(downloads, [])
  await fs.unlink(file)
  await run()
  assert.equal(downloads.length, 1)
  assert.deepEqual(fetched, [])
  assert.deepEqual(await fs.readFile(file), pdf)
  count = 3
  failure = 'ENOSPC'
  const paused = await run()
  assert.equal(paused.status, 'paused')
  assert.equal(paused.errorMessage, 'Something went wrong. If you are a developer, check the console.')
  failure = null
  assert.equal((await run(paused.runId)).status, 'completed')
  assert.equal(await Email.countDocuments({ processingStatus: 'done' }), 3)
  assert.equal(await SyncJob.countDocuments({ status: 'running' }), 0)

  const mail = await Email.findOne({ uid: 1 })
  const target = await Attachment.findOne({ emailId: mail._id, partId: '1' })
  await ExtractedContent.create({ fileId, method: 'ocr', ocrConfidence: 41, text: 'Old extraction' })
  await Attachment.updateMany({ fileId }, { extractionStatus: 'extracted' })
  await fs.unlink(file)
  downloads.length = fetched.length = 0
  const reextraction = createQueue(config, async () => ({
    result: { text: 'Fresh extraction', charCount: 16, method: 'pdf_text' },
  }))
  const api = request(createApp('http://127.0.0.1:5173', { ...config, queue: reextraction }, services))
  const result = await api.post('/api/emails/' + mail.id + '/attachments/sync').expect(202)
  assert.equal(result.body.queued, 2)
  assert.equal(result.body.failed, 0)
  assert.equal(result.body.rejected, 1)
  assert.ok(result.body.available.includes(target.id))
  assert.deepEqual(fetched, [1])
  assert.deepEqual(downloads, ['1.1'])
  assert.deepEqual(await fs.readFile(file), pdf)
  await reextraction.idle()
  await reextraction.stop()
  const detail = await api.get('/api/attachments/' + target.id).expect(200)
  assert.equal(detail.body.text, 'Fresh extraction')
  assert.equal(detail.body.extractionStatus, 'extracted')
  assert.equal(detail.body.ocrConfidence, null)
  await api.post('/api/emails/' + new mongoose.Types.ObjectId() + '/attachments/sync').expect(404)
})
