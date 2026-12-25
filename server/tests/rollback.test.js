import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import { once } from 'node:events'
import { createApp } from '../src/scripts/server.js'
import { MailAccount, Email, Attachment } from '../src/config/models.js'
import { stage, prepareStorage, publish, filePath } from '../src/modules/attachment/storage.service.js'
import { createReadStream } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { MongoMemoryServer } = mongoMemoryServer

test('M8 restore a stopped MongoDB snapshot and Storage into fresh paths, then smoke-test the API', { timeout: 240000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mail-restore-'))
  const source = path.join(root, 'before')
  const backup = path.join(root, 'snapshot')
  const restored = path.join(root, 'after')
  const storage = path.join(source, 'Storage')
  const database = path.join(source, 'db')
  await fs.mkdir(database, { recursive: true })
  let db
  async function start(folder) {
    db = await MongoMemoryServer.create({ instance: { dbPath: path.join(folder, 'db'), launchTimeout: 60000 } })
    await mongoose.connect(db.getUri('rehearsal'))
  }
  async function stop() {
    await mongoose.disconnect()
    if (db) await db.stop({ doCleanup: false })
    db = null
  }
  t.after(async () => { await stop(); await fs.rm(root, { recursive: true, force: true }) })
  await start(source)
  await Promise.all([MailAccount.init(), Email.init(), Attachment.init()])
  await prepareStorage(storage)
  const mailUser = 'restore@example.invalid'
  const account = await MailAccount.create({ email: mailUser, connectionStatus: 'connected' })
  const email = await Email.create({ accountId: account.id, folder: 'INBOX', direction: 'received',
    uidValidity: '1', uid: 1, receivedAt: new Date(), processingStatus: 'done', subject: 'before', hasAttachments: true })
  const fixture = path.join(import.meta.dirname, 'fixtures', 'mixed.pdf')
  const data = await stage(storage, createReadStream(fixture))
  const fileId = await publish(storage, data, 'pdf', 'test')
  await Attachment.create({ emailId: email.id, uid: 1, partId: '2', extension: 'pdf', fileId,
    sha256: data.sha256, sizeBytes: data.sizeBytes, downloadStatus: 'done' })
  assert.equal(await Attachment.countDocuments({ emailId: email.id, fileId }), 1)
  await mongoose.connection.db.admin().command({ fsync: 1 })
  await stop()
  await fs.cp(source, backup, { recursive: true })
  await start(source)
  await Email.updateOne({ _id: email.id }, { subject: 'after' })
  await fs.unlink(filePath(storage, fileId, 'pdf'))
  await stop()
  await fs.cp(backup, restored, { recursive: true })
  await start(restored)
  assert.equal(await Attachment.countDocuments({ emailId: email.id, fileId }), 1, 'missing restored attachment')
  assert.equal((await Email.findById(email.id)).subject, 'before')
  const app = createApp('http://localhost:5173', { mailUser, storagePath: path.join(restored, 'Storage') }, {
    isReachable: async () => true, databaseAvailable: async () => mongoose.connection.readyState === 1,
    verifyLogin: async () => 'connected'
  })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/api'
  async function get(route) {
    const response = await fetch(url + route)
    assert.equal(response.status, 200)
    return response.json()
  }
  assert.equal((await get('/status')).connectionStatus, 'connected')
  assert.equal((await get('/emails')).items[0].subject, 'before')
  assert.equal((await get('/attachments')).items[0].fileId, fileId)
  const bytes = await (await fetch(url + '/files/' + fileId)).arrayBuffer()
  assert.deepEqual(require('node:buffer').Buffer.from(bytes), await fs.readFile(fixture))
  assert.equal(await Email.countDocuments(), 1)
})
