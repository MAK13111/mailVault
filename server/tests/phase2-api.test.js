import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import { createApp } from '../src/scripts/server.js'
import { MailAccount, Email, MailAnalysis, Candidate, Department, AiRequest } from '../src/config/models.js'
import { kolkataDate } from '../src/utils/dates.js'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { MongoMemoryServer } = mongoMemoryServer

test('Phase 2 APIs filter, correct, score, retry and extend Phase 1 stats in the active account', { timeout: 120000 }, async t => {
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => { await mongoose.disconnect(); await db.stop() })
  await mongoose.connect(db.getUri())
  const config = { mailUser: 'phase2@example.test', imapHost: 'example.test', imapPort: 993, aiEnabled: false }
  const account = await MailAccount.create({
    email: config.mailUser, imapHost: config.imapHost, imapPort: 993, connectionStatus: 'connected',
  })
  const foreign = await MailAccount.create({ email: 'foreign@example.test', connectionStatus: 'connected' })
  const department = await Department.create({ name: 'Test Department', requiredSkills: ['React'] })
  const inactive = await Department.create({ name: 'Former Department', isActive: false })
  let uid = 0
  async function mail(fields = {}) {
    return Email.create({
      accountId: account.id, folder: 'INBOX', uidValidity: '1', uid: ++uid, direction: 'received',
      receivedAt: new Date(), processingStatus: 'done', bodyText: 'Synthetic private mail', ...fields,
    })
  }
  async function categorize(email, category, fields = {}) {
    return MailAnalysis.create({ emailId: email.id, status: 'done', category, categorySource: 'ai', ...fields })
  }

  const resume = await mail({ subject: 'Synthetic CV [a+b]' })
  const resume2 = await mail({ subject: 'Shared file', receivedAt: new Date(Date.now() - 8 * 86400000) })
  const pending = await mail({ subject: 'Waiting' })
  const rejected = await mail({ subject: 'Failed analysis' })
  const received = await mail({ subject: 'Folder exact', fromEmail: 'find+suffix@example.test' })
  const sent = await mail({ direction: 'sent', folder: 'Sent', subject: 'Sent [a+b]' })
  const outside = await mail({ accountId: foreign.id, subject: 'Outside [a+b]' })

  await categorize(resume, 'resume', { needsReview: true })
  await categorize(resume2, 'resume')
  await categorize(received, 'others')
  await categorize(sent, 'resume')
  await categorize(outside, 'resume')
  await MailAnalysis.create({ emailId: rejected.id, status: 'failed', error: 'INVALID_OUTPUT' })

  const section = { score: 80, reason: 'Fixture', items: ['React'] }
  const resumeProfile = { overallScore: 80, sections: {
    skills: section, strengths: section, experience: section, projects: section, industryRelevance: section,
  } }
  const entry = await Candidate.create({
    sourceKey: 'file_fixture', fileId: 'file_fixture', emailIds: [resume.id, resume2.id, outside.id],
    name: 'Fixture', departmentId: department.id, skills: ['React'], resumeProfile, priority: 'view_first', workMode: 'onsite',
    experienceYears: 3,
  })
  const hidden = await Candidate.create({ sourceKey: 'outside', emailIds: [outside.id, sent.id], priority: 'view_first' })
  const unrated = await Candidate.create({ sourceKey: 'shared-resume', emailIds: [resume.id], name: 'Unassigned' })
  const request = { task: 'rank_resumes', emailId: resume.id, modelId: 'fixture:free', promptVersion: 'resume-ranking-v1',
    inputHash: 'fixture', attempt: 1, status: 'success', rawResponse: 'synthetic response' }
  await AiRequest.create(request)
  await AiRequest.create({ ...request, createdAt: new Date(Date.now() - 2 * 86400000) })

  const server = createApp('http://localhost:5173', config).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/api'
  async function call(path, status = 200, method = 'GET', body) {
    const response = await fetch(url + path, { method,
      ...(body !== undefined && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
    })
    const data = await response.json()
    assert.equal(response.status, status, JSON.stringify(data))
    assert.doesNotMatch(JSON.stringify(data), /Synthetic private mail|synthetic response|sourceKey/)
    return data
  }

  const exact = await call('/categorized?category=resume&needsReview=true&q=' + encodeURIComponent('[a+b]'))
  assert.equal(exact.total, 1)
  assert.equal(exact.items[0].id, resume.id)
  assert.equal(exact.items[0].analysis.category, 'resume')
  assert.equal((await call('/categorized?needsReview=false&q=' + encodeURIComponent('find+suffix'))).items[0].id, received.id)
  assert.equal((await call('/categorized?page=2')).items.length, 0)
  await call('/categorized?category=bad', 400)
  await call('/categorized?category=joining_letter', 400)
  await call('/emails/' + resume.id + '/category', 400, 'PATCH', { category: 'joining_proposal' })
  assert.deepEqual(await call('/ai/score-resumes', 503, 'POST'), {
    error: { code: 'AI_PAUSED', message: 'AI processing is paused or temporarily unavailable' },
  })
  await call('/categorized?needsReview=maybe', 400)
  await call('/categorized?q=x&q=y', 400)

  assert.equal((await call('/candidates')).items[0].id, entry.id)
  const filtered = await call('/candidates?department=' + department.id + '&priority=view_first&workMode=onsite&sort=recent')
  assert.equal(filtered.total, 1)
  assert.deepEqual(new Set(filtered.items[0].emailIds), new Set([resume.id, resume2.id]))
  assert.equal(filtered.items[0].department.name, department.name)
  assert.equal((await call('/candidates?department=unassigned')).items[0].id, unrated.id)
  const olderDate = kolkataDate(resume2.receivedAt)
  const dated = await call('/candidates?from=' + olderDate + '&to=' + olderDate)
  assert.deepEqual(dated.items[0].emailIds, [resume2.id])
  await call('/candidates?from=2026-02-30', 400)
  await call('/candidates?from=2026-02-10&to=2026-02-01', 400)
  assert.equal((await call('/candidates?page=2')).items.length, 0)
  await call('/candidates?sort=bad', 400)
  await call('/candidates?department=not-id', 400)
  await call('/candidates?priority=bad', 400)
  assert.deepEqual(await call('/candidates/rank', 503, 'POST', { role: 'Synthetic controls role' }), {
    error: { code: 'AI_PAUSED', message: 'AI processing is paused or temporarily unavailable' },
  })
  assert.equal((await call('/candidates/rank', 400, 'POST', { role: ' ' })).error.code, 'INVALID_INPUT')

  const initial = await call('/stats')
  assert.equal(initial.savedMails, 6)
  assert.deepEqual(initial.folderCounts, { all: 6, inbox: 5, sent: 1 })
  assert.equal(initial.analysis.categoryCounts.resume, 2)
  assert.equal(initial.analysis.categoryCounts.others, 1)
  assert.equal(initial.analysis.perDay.length, 7)
  assert.equal(initial.analysis.perDay.at(-1).date, kolkataDate(Date.now()))
  assert.equal(initial.analysis.perDay.reduce((sum, row) => sum + row.resume, 0), 1)
  assert.equal(initial.analysis.unviewedViewFirst, 1)
  assert.equal(initial.analysis.needsReview, 1)
  assert.equal(initial.analysis.failed, 1)
  assert.equal(initial.analysis.priorityCounts.not_rated, 1)
  assert.equal(initial.analysis.byDepartment.find(row => row.departmentId === department.id).count, 1)
  assert.deepEqual(await call('/ai/status'), {
    enabled: false, pending: 1, done: 3, failed: 1, usedToday: 1, dailyLimit: 1000, pauseReason: 'AI_DISABLED',
  })

  await call('/candidates/' + hidden.id, 404, 'PATCH', { isViewed: true })
  await call('/candidates/' + entry.id, 400, 'PATCH', { departmentId: inactive.id })
  await call('/candidates/' + entry.id, 400, 'PATCH', { rating: 10 })
  const edited = await call('/candidates/' + entry.id, 200, 'PATCH', { departmentId: department.id, isViewed: true })
  assert.equal(edited.departmentSource, 'user')
  assert.equal(edited.isViewed, true)
  assert.equal(edited.resumeProfile.overallScore, 80)
  assert.deepEqual(edited.department, { id: department.id, name: department.name, isActive: true })
  assert.equal((await call('/stats')).analysis.unviewedViewFirst, 0)
  const unassigned = await call('/candidates/' + entry.id, 200, 'PATCH', { departmentId: null })
  assert.equal(unassigned.resumeProfile.overallScore, 80)
  assert.equal(unassigned.priority, 'view_first')

  await call('/emails/' + outside.id + '/category', 404, 'PATCH', { category: 'others' })
  await call('/emails/' + sent.id + '/category', 404, 'PATCH', { category: 'others' })
  await call('/emails/' + pending.id + '/category', 400, 'PATCH', { category: 'other' })
  const corrected = await call('/emails/' + resume.id + '/category', 200, 'PATCH', { category: 'others' })
  assert.deepEqual(corrected, {
    emailId: resume.id, category: 'others', status: 'done', categorySource: 'user', needsReview: false,
  })
  const savedCategory = await MailAnalysis.findOne({ emailId: resume.id }).lean()
  assert.equal(savedCategory.confidence, undefined)
  assert.equal(savedCategory.reason, undefined)
  assert.equal((await call('/candidates')).total, 1)
  await call('/emails/' + resume2.id + '/category', 200, 'PATCH', { category: 'others' })
  assert.equal((await call('/candidates')).total, 0)
  const setResume = await call('/emails/' + pending.id + '/category', 200, 'PATCH', { category: 'resume' })
  assert.deepEqual(setResume, {
    emailId: pending.id, category: 'resume', status: 'pending', categorySource: 'user', needsReview: false,
  })

  assert.deepEqual(await call('/ai/retry', 202, 'POST'), { retried: 0 })
  assert.deepEqual(await call('/ai/retry', 202, 'POST', {}), { retried: 0 })
  assert.deepEqual(await call('/ai/retry', 400, 'POST', { emailId: outside.id }), {
    error: { code: 'INVALID_INPUT', message: 'Invalid request' },
  })
  const status = await call('/ai/status')
  assert.equal(status.pending, 1)
  assert.equal(status.failed, 1)
  assert.equal(status.usedToday, 1)

  const more = await Email.insertMany(Array.from({ length: 26 }, () => ({
    accountId: account.id, folder: 'INBOX', uidValidity: '1', uid: ++uid, direction: 'received',
    receivedAt: new Date(), processingStatus: 'done', subject: 'Page fixture',
  })))
  await MailAnalysis.collection.insertMany(more.map(row => ({
    emailId: row._id, category: 'joining_letter', categorySource: 'rule', status: 'done',
  })))
  const first = await call('/categorized?category=others')
  const second = await call('/categorized?category=others&page=2')
  assert.equal(first.total, 29)
  assert.ok(first.items.every(row => row.analysis.category === 'others'))
  assert.equal(first.items.length, 25)
  assert.equal(second.total, first.total)
  assert.equal(second.items.length, 4)
  assert.ok(!first.items.some(row => row.id === second.items[0].id))

  await Candidate.insertMany(Array.from({ length: 26 }, (_, index) => ({
    sourceKey: 'fake-page-' + index, emailIds: [pending.id], priority: 'low',
  })))
  assert.equal((await call('/candidates?priority=low')).items.length, 25)
  assert.equal((await call('/candidates?priority=low&page=2')).items.length, 1)
})

test('a provider failure leaves AI pending while mail sync still completes', { timeout: 120000 }, async t => {
  const { setTimeout: wait } = require('node:timers/promises')
  const { Buffer } = require('node:buffer')
  const { createResumeQueue } = require('../src/modules/resume/resume-queue.service.js')
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => { await mongoose.disconnect(); await db.stop() })
  await mongoose.connect(db.getUri())
  const config = {
    mailUser: 'sync-fixture@example.test', imapHost: 'example.test', imapPort: 993,
    aiEnabled: true, aiBackfillApproved: true, syncSentEnabled: false,
  }
  const requestedFiles = []
  config.brainer = {
    pauseReason: () => null,
    async run({ fileId }) {
      requestedFiles.push(fileId)
      throw Object.assign(new Error('Synthetic provider failure'), { code: 'RETRY_LATER' })
    },
  }
  config.aiQueue = createResumeQueue(config)
  t.after(config.aiQueue.stop)
  const receivedAt = new Date('2026-11-12T12:00:00Z')
  config.now = () => new Date('2026-12-25T12:00:00Z')
  const services = {
    isReachable: async () => true,
    databaseAvailable: async () => true,
    verifyLogin: async () => 'connected',
    createClient() {
      return {
        async connect() {},
        close() {},
        async mailboxOpen(folder, options) {
          assert.equal(folder, 'INBOX')
          assert.deepEqual(options, { readOnly: true })
          return { uidValidity: 1n, readOnly: true }
        },
        async search() { return [1] },
        async fetchAll() { return [{ uid: 1, internalDate: receivedAt }] },
        async fetchOne() { return { headers: Buffer.from('\r\n'), internalDate: receivedAt, envelope: {
          subject: 'Synthetic sync fixture', messageId: '<fixture@example.test>',
        } } },
      }
    },
  }
  const server = createApp('http://localhost:5173', config, services).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  const response = await fetch(base + '/sync', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: null, to: null }),
  })
  assert.equal(response.status, 202)
  let current
  for (let index = 0; index < 100; index++) {
    current = await (await fetch(base + '/sync/current')).json()
    if (current.status !== 'running') break
    await wait(30)
  }
  assert.equal(current.status, 'completed')
  assert.equal(current.processed, 1)
  assert.equal(current.failed, 0)
  // Wait for the scan triggered by sync before simulating a completed extraction.
  await config.aiQueue.recover()
  assert.deepEqual(requestedFiles, [])

  const stored = await Email.findOne({ subject: 'Synthetic sync fixture' })
  assert.equal(stored.processingStatus, 'done')
  const { Attachment, ExtractedContent } = require('../src/config/models.js')
  await ExtractedContent.create({ fileId: 'file_fixture', method: 'pdf_text',
    text: 'Fixture Curriculum Vitae. Professional experience in controls and commissioning. Education Diploma in Engineering. Technical Skills PLC programming and instrumentation.' })
  await Attachment.create({ emailId: stored._id, uid: stored.uid, partId: '1', fileId: 'file_fixture',
    downloadStatus: 'done', extractionStatus: 'extracted' })
  await config.aiQueue.recover()

  assert.deepEqual(requestedFiles, ['file_fixture'])
  const analysis = await MailAnalysis.findOne({ emailId: stored.id }).lean()
  assert.equal(analysis.status, 'pending')
  assert.equal(analysis.error, 'RETRY_LATER')
})
