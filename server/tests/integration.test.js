import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import models from '../src/config/models.js'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { MongoMemoryServer } = mongoMemoryServer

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

  const { seedDepartments } = require('../src/modules/department/department.service.js')
  const { Department, MailAnalysis, Candidate } = models
  await seedDepartments()
  assert.equal(await Department.countDocuments(), 3)
  const department = await Department.findOne({ name: 'Full Stack MERN' })
  assert.ok(department.isActive)
  assert.ok(department.requiredSkills.includes('React'))
  await Department.updateOne({ _id: department.id }, { requiredSkills: ['React'] })
  await seedDepartments()
  assert.deepEqual((await Department.findById(department.id)).requiredSkills, ['React'])
  await assert.rejects(Department.create({ name: 'full stack mern' }), duplicate)
  await MailAnalysis.create({ emailId: first.id })
  await assert.rejects(MailAnalysis.create({ emailId: first.id }), duplicate)
  await Candidate.create({ sourceKey: 'file_1', emailIds: [first.id] })
  await Candidate.create({ sourceKey: 'file_1#2', emailIds: [first.id] })
  await assert.rejects(Candidate.create({ sourceKey: 'file_1' }), duplicate)

  const { purgeRawResponses } = require('../src/modules/brainer/ai-retention.service.js')
  const request = {
    task: 'rank_resumes', emailId: first.id, modelId: 'fixture:free', promptVersion: '1',
    inputHash: 'fixture', attempt: 1, status: 'success', output: { category: 'others' }, rawResponse: 'fixture',
  }
  const [old, recent] = await models.AiRequest.create([
    { ...request, createdAt: new Date('2026-11-23T00:00:00Z') },
    { ...request, createdAt: new Date('2026-11-25T00:00:00Z') },
  ])
  assert.equal((await purgeRawResponses(new Date('2026-12-24T00:00:00Z'))).modifiedCount, 1)
  const retained = await models.AiRequest.findById(old.id).select('+rawResponse').lean()
  assert.equal(retained.rawResponse, undefined)
  assert.deepEqual(retained.output, request.output)
  assert.equal(retained.inputHash, request.inputHash)
  assert.equal(retained.status, 'success')
  assert.equal((await models.AiRequest.findById(recent.id).select('+rawResponse').lean()).rawResponse, 'fixture')
})

test('failed login leaves every MongoDB collection unchanged', async t => {
  const { once } = require('node:events')
  const { createApp } = require('../src/scripts/server.js')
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

test('Brainer persists a fake OpenRouter response and reuses validated output', async t => {
  const { createBrainer } = require('../src/modules/brainer/brainer.service.js')
  const { AiRequest } = models
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => { await mongoose.disconnect(); await db.stop() })
  await mongoose.connect(db.getUri())
  const model = {
    id: 'fixture:free', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format'],
    architecture: { input_modalities: ['text'], output_modalities: ['text'] }, context_length: 8192,
    benchmarks: { artificial_analysis: { intelligence_index: 20 } },
  }
  const output = { ranking: [] }
  let completions = 0
  const brainer = createBrainer({ aiEnabled: true, aiDailyLimit: 1000, openRouterApiKey: 'fake' }, {
    async fetcher(url) {
      if (url.endsWith('/models/user')) return { ok: true, json: async () => ({ data: [model] }) }
      completions++
      return { ok: true, json: async () => ({
        choices: [{ message: { content: JSON.stringify(output) } }], usage: { prompt_tokens: 20, completion_tokens: 10 },
      }) }
    },
  })
  t.after(brainer.stop)
  await brainer.start()
  const request = { task: 'rank_resumes', context: { role: 'Fixture', candidates: [] } }
  const result = await brainer.run(request)
  const saved = await AiRequest.findById(result.requestId).select('+rawResponse').lean()
  assert.equal(saved.status, 'success')
  assert.equal(saved.errorCode, undefined)
  assert.equal(saved.rawResponse, JSON.stringify(output))
  assert.equal(saved.inputTokens, 20)
  assert.deepEqual(saved.output, output)
  await AiRequest.updateOne({ _id: result.requestId }, { $unset: { rawResponse: '' } })
  assert.deepEqual(await brainer.run(request), result)
  assert.equal(completions, 1)
})
