import assert from 'node:assert/strict'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import request from 'supertest'
import { backfillMailSources } from '../src/config/db.js'
import { readConfig } from '../src/config/env.js'
import { Attachment, Email, ExtractedContent, MailAccount, ResumeDocument } from '../src/config/models.js'
import { createResumeQueue } from '../src/modules/resume/resume-queue.service.js'
import { createApp } from './test-app.js'

const env = {
  MONGODB_URI: 'mongodb://127.0.0.1/test',
  MAIL_USER: 'primary@example.test', MAIL_PASSWORD: 'primary-fixture', IMAP_HOST: 'imap.example.test',
  MAIL_USER_2: 'secondary@example.test', MAIL_PASSWORD_2: 'secondary-fixture',
}

test('second mailbox settings are optional and can reuse or override the IMAP server', () => {
  assert.equal(readConfig({ ...env, MAIL_USER_2: '', MAIL_PASSWORD_2: '' }).secondaryMailbox, undefined)
  assert.throws(() => readConfig({ ...env, MAIL_PASSWORD_2: '' }), /MAIL_USER_2 and MAIL_PASSWORD_2/)
  assert.throws(() => readConfig({ ...env, MAIL_USER_2: env.MAIL_USER }), /different mailbox/)
  assert.throws(() => readConfig({ ...env, IMAP_PORT_2: '99999' }), /IMAP_PORT_2/)
  assert.deepEqual(readConfig(env).secondaryMailbox, {
    mailUser: env.MAIL_USER_2, mailPassword: env.MAIL_PASSWORD_2,
    imapHost: env.IMAP_HOST, imapPort: 993, imapSentFolder: '',
  })
  assert.equal(readConfig({ ...env, IMAP_HOST_2: 'imap.second.test', IMAP_PORT_2: '999' }).secondaryMailbox.imapPort, 999)
})

test('mail sources are backfilled and both configured mailboxes sync and read independently', async t => {
  const db = await mongoMemoryServer.MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => { await mongoose.disconnect(); await db.stop() })
  await mongoose.connect(db.getUri())
  const config = readConfig({ ...env, SYNC_SENT_ENABLED: 'false' })
  const date = new Date('2026-12-20T10:00:00Z')
  config.now = () => date
  const [primary, secondary] = await MailAccount.create([env.MAIL_USER, env.MAIL_USER_2].map(email => ({
    email, imapHost: config.imapHost, imapPort: config.imapPort, connectionStatus: 'connected',
  })))
  const makeMail = (accountId, uid, labeled) => ({
    accountId, uid, folder: 'INBOX', uidValidity: '1', direction: 'received', receivedAt: date,
    ...(labeled && { source_mail: 'original@example.test' }),
  })
  const [oldPrimary, oldSecondary, orphan, labeled] = await Email.create([
    makeMail(primary._id, 1), makeMail(secondary._id, 1),
    makeMail(new mongoose.Types.ObjectId(), 1), makeMail(primary._id, 2, true),
  ])
  await backfillMailSources(config.mailUser)
  await backfillMailSources('different@example.test')
  const sources = await Promise.all([oldPrimary, oldSecondary, orphan, labeled].map(async row =>
    (await Email.findById(row._id)).source_mail))
  assert.deepEqual(sources, [env.MAIL_USER, env.MAIL_USER_2, env.MAIL_USER, 'original@example.test'])

  const loggedIn = []
  let uid = 99
  let offline
  const services = {
    isReachable: async mailbox => mailbox.mailUser !== offline, databaseAvailable: async () => true,
    verifyLogin: async mailbox => { loggedIn.push([mailbox.mailUser, mailbox.mailPassword]); return 'connected' },
    createClient: mailbox => ({
      connect() {}, close() {}, mailboxOpen: async () => ({ uidValidity: 1, readOnly: true }),
      search: async () => [uid], fetchAll: async () => [{ uid, internalDate: date }],
      fetchOne: async () => ({ internalDate: date, envelope: { subject: mailbox.mailUser } }),
    }),
  }
  const api = request(createApp(config.origin, config, services))
  await api.get('/api/mailboxes').expect(200, { items: [
    { id: 'primary', email: env.MAIL_USER }, { id: 'secondary', email: env.MAIL_USER_2 }, { id: 'both', email: 'Both' },
  ] })
  const second = '/api/mailboxes/secondary'
  async function sync(prefix) {
    await api.post(prefix + '/sync').send({ from: null, to: null }).expect(202)
    for (let attempt = 0; attempt < 150; attempt++) {
      const status = (await api.get(prefix + '/sync/current').expect(200)).body
      if (status.status !== 'running') return status
      await wait(20)
    }
    assert.fail('Sync did not complete')
  }
  const runs = await Promise.all([sync('/api'), sync(second)])
  assert.ok(runs.every(run => run.status === 'completed' && run.newProcessed === 1))
  assert.deepEqual(loggedIn.sort(), [[env.MAIL_USER, env.MAIL_PASSWORD], [env.MAIL_USER_2, env.MAIL_PASSWORD_2]])
  const [primaryList, secondaryList] = await Promise.all([api.get('/api/emails'), api.get(second + '/emails')])
  const primaryMail = primaryList.body.items.find(row => row.subject === env.MAIL_USER)
  const secondaryMail = secondaryList.body.items.find(row => row.subject === env.MAIL_USER_2)
  assert.equal(primaryMail.source_mail, env.MAIL_USER)
  assert.equal(secondaryMail.source_mail, env.MAIL_USER_2)
  assert.ok(!primaryList.body.items.some(row => row.id === secondaryMail.id))
  assert.ok(!secondaryList.body.items.some(row => row.id === primaryMail.id))
  await api.get(second + '/emails/' + primaryMail.id).expect(404)
  await api.get('/api/emails/' + secondaryMail.id).expect(404)

  const both = '/api/mailboxes/both'
  const combinedList = await api.get(both + '/emails').expect(200)
  assert.deepEqual(combinedList.body.folderCounts, { all: 5, inbox: 5, sent: 0 })
  assert.ok(combinedList.body.items.some(row => row.id === primaryMail.id))
  assert.ok(combinedList.body.items.some(row => row.id === secondaryMail.id))
  await api.get(both + '/emails/' + primaryMail.id).expect(200)
  await api.get(both + '/emails/' + secondaryMail.id).expect(200)
  await api.get(both + '/emails/' + orphan.id).expect(404)
  await api.post(both + '/emails/' + secondaryMail.id + '/attachments/sync').expect(202)
  assert.deepEqual(loggedIn.at(-1), [env.MAIL_USER_2, env.MAIL_PASSWORD_2])

  uid = 100
  const combined = await sync(both)
  assert.equal(combined.status, 'completed')
  assert.equal(combined.newTotal, 2)
  assert.equal(combined.newProcessed, 2)
  offline = env.MAIL_USER_2
  uid = 101
  const partial = await sync(both)
  assert.equal(partial.status, 'completed')
  assert.equal(partial.newTotal, 1)
  assert.match(partial.warning, /secondary@example\.test/)
  await Email.updateOne({ _id: secondaryMail.id }, { processingStatus: 'failed', failureStage: 'mail' })
  const dashboard = await api.get(both + '/stats').expect(200)
  assert.equal(dashboard.body.savedMails, 8)
  assert.equal(dashboard.body.needsAttention.find(item => item.emailId === secondaryMail.id).retry.mailbox, 'secondary')

  const fileId = 'shared-resume'
  await ExtractedContent.create({ fileId, method: 'pdf_text', resumeEligible: true })
  await Attachment.create([oldPrimary, oldSecondary].map(mail => ({
    emailId: mail._id, fileId, uid: mail.uid, partId: '1', downloadStatus: 'done', extractionStatus: 'extracted',
  })))
  await Email.updateMany({ _id: { $in: [oldPrimary._id, oldSecondary._id] } }, { processingStatus: 'done' })
  await ResumeDocument.create({ accountId: primary._id, fileId, status: 'done' })
  const counts = (await api.get(both + '/ai/score-resumes').expect(200)).body
  assert.deepEqual([counts.total, counts.scored, counts.failed, counts.pending], [2, 1, 0, 1])

  const analysisConfig = { ...config, aiEnabled: true, aiBackfillApproved: true, brainer: { pauseReason: () => 'RATE_LIMITED' } }
  analysisConfig.aiQueue = createResumeQueue(analysisConfig)
  analysisConfig.secondaryMailbox = { ...config.secondaryMailbox,
    aiQueue: createResumeQueue({ ...analysisConfig, ...config.secondaryMailbox }),
  }
  const analysisApi = request(createApp(config.origin, analysisConfig, services))
  try {
    const score = await analysisApi.post(both + '/ai/score-resumes').expect(202)
    assert.deepEqual(score.body.jobs.map(({ email }) => email), [env.MAIL_USER, env.MAIL_USER_2])
    const progress = await analysisApi.get(both + '/ai/score-resumes').expect(200)
    assert.equal(progress.body.active, true)
    assert.deepEqual([progress.body.total, progress.body.scored], [2, 1])
    await analysisApi.post(both + '/ai/reanalyze-resumes').expect(409)

    await MailAccount.updateMany({ _id: { $in: [primary._id, secondary._id] } }, { $set: { 'resumeScoring.completedAt': date } })
    const reanalysis = await analysisApi.post(both + '/ai/reanalyze-resumes').expect(202)
    assert.deepEqual(reanalysis.body.jobs.map(({ email }) => email), [env.MAIL_USER, env.MAIL_USER_2])
    const updates = await analysisApi.get(both + '/ai/reanalyze-resumes').expect(200)
    assert.deepEqual(updates.body.jobs.map(({ job }) => job.id), reanalysis.body.jobs.map(({ job }) => job.id))
    assert.deepEqual(updates.body.jobs.map(({ job }) => job.total), [1, 0])
    await analysisConfig.secondaryMailbox.aiQueue.recover()

    const partialScore = await analysisApi.post(both + '/ai/score-resumes').expect(202)
    assert.deepEqual(partialScore.body.jobs.map(({ email }) => email), [env.MAIL_USER_2])
    assert.match(partialScore.body.warning, /primary@example\.test/)
  } finally {
    await Promise.all([analysisConfig.aiQueue.stop(), analysisConfig.secondaryMailbox.aiQueue.stop()])
  }
})
