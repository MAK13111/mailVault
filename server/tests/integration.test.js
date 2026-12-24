const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server-core')
const models = require('../models')

test('MongoDB enforces identity and permits shared file references', async t => {
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => {
    await mongoose.disconnect()
    await db.stop()
  })
  await mongoose.connect(db.getUri())
  await Promise.all(Object.values(models).map(model => model.init()))
  const { MailAccount, SyncJob, Email, Attachment, ExtractedContent } = models
  const duplicate = { code: 11000 }
  const account = { email: 'test@example.org', connectionStatus: 'connected' }
  const { _id: accountId } = await MailAccount.create(account)
  await assert.rejects(MailAccount.create(account), duplicate)
  const job = { accountId, runId: 'r', folder: 'INBOX' }
  await SyncJob.create(job)
  await SyncJob.create({ ...job, folder: 'Sent' })
  const mail = { accountId, folder: 'INBOX', uidValidity: '1', uid: 1, direction: 'received', receivedAt: new Date() }
  const first = await Email.create(mail)
  await assert.rejects(Email.create(mail), duplicate)
  const second = await Email.create({ ...mail, folder: 'Sent', direction: 'sent' })
  const file = { emailId: first.id, uid: 1, partId: '2', fileId: 'file_1' }
  await Attachment.create(file)
  await assert.rejects(Attachment.create(file), duplicate)
  await Attachment.create({ ...file, emailId: second.id })
  assert.equal(await Attachment.countDocuments({ fileId: file.fileId }), 2)
  const content = { fileId: file.fileId, method: 'pdf_text' }
  await ExtractedContent.create(content)
  await assert.rejects(ExtractedContent.create(content), duplicate)
})

test('failed login leaves every MongoDB collection unchanged', async t => {
  const { once } = require('node:events')
  const { createApp } = require('../server')
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => {
    await mongoose.disconnect()
    await db.stop()
  })
  await mongoose.connect(db.getUri())
  const services = {
    isReachable: async () => true,
    databaseAvailable: async () => mongoose.connection.readyState === 1,
    verifyLogin: async () => 'WRONG_CREDENTIALS'
  }
  const server = createApp('http://localhost:5173', {}, services).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/status')
  assert.equal(response.status, 401)
  assert.equal((await response.json()).error.code, 'WRONG_CREDENTIALS')
  for (const model of Object.values(models)) {
    assert.equal(await model.countDocuments(), 0)
  }
})
