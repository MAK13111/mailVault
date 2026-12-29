import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { createApp } from './test-app.js'
import mongoMemoryServer from 'mongodb-memory-server-core'
import { Email, Attachment, ExtractedContent, MailAccount, Candidate, MailAnalysis, AiRequest, ResumeDocument } from '../src/config/models.js'
import { createResumeQueue } from '../src/modules/resume/resume-queue.service.js'
import { createBrainer } from '../src/modules/brainer/brainer.service.js'
import { resetLegacyAi } from '../src/modules/resume/reset-legacy-ai.service.js'
import { pruneAiSchema } from '../src/modules/resume/prune-ai-schema.service.js'
import { currentAndPreviousCalendarMonth, previousCalendarMonth } from '../src/utils/dates.js'
import { resumePriority, refreshLowResumePriorities } from '../src/modules/candidate/candidate-priority.service.js'
import { isResume } from '../src/utils/resume-screen.js'
import { backfillResumeEligibility } from '../src/modules/resume/resume-scoring.service.js'
import { parseResume, parseRanking } from '../src/modules/brainer/resume-output.js'
import { candidates, rankCandidates } from '../src/modules/candidate/candidate.service.js'
import { analysisStats } from '../src/modules/dashboard/dashboard-analysis.service.js'
import { RESUME_VERSION } from '../src/modules/brainer/prompts.js'
import Department from '../src/modules/department/department.model.js'
import { refreshProfiles } from '../src/modules/resume/resume-profiles.service.js'

const { MongoMemoryServer } = mongoMemoryServer

const resume = 'Jane Fixture\nProfessional Experience\nCommissioned industrial automation systems. Education\nDiploma in Engineering. Technical Skills\nPLC and controls.'
const now = () => new Date('2026-01-07T10:00:00Z')
const section = { score: 74, items: ['PLC'], reason: 'Project evidence' }
const person = { name: 'Jane Fixture', overallScore: 75, experienceYears: 3, departmentId: null,
  workMode: 'not_stated', fieldWork: 'not_stated', workLocation: null,
  sections: { skills: section, strengths: section, experience: section, projects: section, industryRelevance: section },
}

test('reanalysis matches reordered candidates and keeps manual review fields out of AI updates', async t => {
  const mail = { _id: 'mail', accountId: 'account', receivedAt: now() }
  const saved = [{ _id: 'first', name: person.name, sourceKey: 'account@file@v1#1' },
    { _id: 'second', name: 'John Fixture', sourceKey: 'account@file@v1#2' }]
  t.mock.method(Candidate, 'find', () => ({ sort: () => ({ lean: async () => saved }) }))
  const updates = t.mock.method(Candidate, 'updateOne', async () => {})
  assert.equal(await refreshProfiles(mail, 'file', [person]), false)
  assert.equal(updates.mock.callCount(), 0)

  assert.equal(await refreshProfiles(mail, 'file', [{ ...person, name: 'John Fixture', overallScore: 88 }, person]), true)
  const [[match, profile], [departmentMatch], [otherMatch]] = updates.mock.calls.map(call => call.arguments)
  assert.deepEqual(match, { _id: 'second' })
  assert.equal(profile.$set.resumeProfile.overallScore, 88)
  assert.equal(profile.$set.isViewed, undefined)
  assert.equal(profile.$set.departmentId, undefined)
  assert.deepEqual(departmentMatch, { _id: 'second', departmentSource: { $ne: 'user' } })
  assert.deepEqual(otherMatch, { _id: 'first' })
})

test('uses the entire previous calendar month in Kolkata and validates AI section scores', () => {
  assert.deepEqual(previousCalendarMonth(now()), {
    $gte: new Date('2025-11-30T18:30:00Z'), $lt: new Date('2025-12-31T18:30:00Z'),
  })
  assert.deepEqual(currentAndPreviousCalendarMonth(now()), {
    $gte: new Date('2025-11-30T18:30:00Z'), $lt: new Date('2026-01-31T18:30:00Z'),
  })
  assert.equal(resumePriority(49), 'low')
  assert.equal(resumePriority(50), 'worth_a_look')
  assert.equal(resumePriority(69), 'worth_a_look')
  assert.equal(resumePriority(70), 'view_first')
  assert.equal(isResume(resume), true)
  assert.equal(isResume('Invoice. ' + 'Generic billing and payment details. '.repeat(10)), false)
  assert.equal(isResume('Resume'), false)
  assert.equal(parseResume(JSON.stringify({ candidates: [person] }), { departments: [] }).candidates[0].overallScore, 75)
  const bad = { ...person, sections: { ...person.sections, skills: { ...section, score: 0 } } }
  assert.equal(parseResume(JSON.stringify({ candidates: [bad] }), { departments: [] }), null)
  assert.equal(parseRanking(JSON.stringify({ ranking: [{ id: 'unseen', score: 90, reason: 'Fixture' }] }),
    { candidates: [{ id: 'saved' }] }), null)
})

test('screens attachments locally, deduplicates, keeps corrections and clears only legacy AI results', async t => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '8.3.16' } })
  t.after(async () => { await mongoose.disconnect(); await mongo.stop() })
  await mongoose.connect(mongo.getUri())
  await ResumeDocument.init()
  const config = { mailUser: 'fixture@example.test', imapHost: 'imap.example.test', imapPort: 993, now,
    aiEnabled: true, aiBackfillApproved: true, resumeIndustries: 'Industrial automation' }
  const account = await MailAccount.create({ email: config.mailUser, connectionStatus: 'connected', imapHost: config.imapHost, imapPort: config.imapPort })
  const mail = (uid, receivedAt) => Email.create({ accountId: account._id, folder: 'Inbox', uidValidity: '1', uid,
    direction: 'received', receivedAt, bodyText: 'INBOX BODY MUST NEVER BE SENT', processingStatus: 'done' })
  const part = (email, fileId, partId) => Attachment.create({ emailId: email._id, fileId, uid: email.uid, partId,
    downloadStatus: 'done', extractionStatus: 'extracted' })
  const [eligible, duplicate, tooOld, tooNew] = await Promise.all([
    mail(1, '2025-12-12T15:00:00Z'), mail(2, '2025-12-10T15:00:00Z'),
    mail(3, '2025-11-30T18:29:59Z'), mail(4, '2025-12-31T18:30:00Z'),
  ])
  await Promise.all([part(eligible, 'file_a', '1'), part(eligible, 'file_b', '2'),
    part(duplicate, 'file_a', '1'), part(tooOld, 'file_old', '1'), part(tooNew, 'file_new', '1')])
  await ExtractedContent.insertMany([
    { fileId: 'file_a', text: resume, method: 'pdf_text' },
    { fileId: 'file_b', text: 'Invoice. ' + 'Billing details and payment history. '.repeat(10), method: 'pdf_text' },
    { fileId: 'file_old', text: resume, method: 'pdf_text' }, { fileId: 'file_new', text: resume, method: 'pdf_text' },
  ])
  const departmentId = new mongoose.Types.ObjectId()
  await MailAnalysis.insertMany([{ emailId: eligible._id, category: 'resume', categorySource: 'user', status: 'done' },
    { emailId: tooOld._id, category: 'resume', categorySource: 'ai', status: 'done' }])
  await Candidate.insertMany([
    { sourceKey: 'legacy-manual', name: person.name, fileId: 'file_a', emailIds: [eligible._id],
      departmentSource: 'user', departmentId, skills: ['Old guess'], rating: 9 },
    { sourceKey: 'legacy-ai', name: 'Old guess', emailIds: [tooOld._id], departmentSource: 'ai', rating: 9 },
  ])
  await AiRequest.collection.insertOne({ task: 'analyze_mail', emailId: eligible._id, modelId: 'fake:free', promptVersion: 'old',
    inputHash: 'fixture', attempt: 1, status: 'success', output: { fixture: true }, rawResponse: 'raw fixture' })
  const calls = []
  let analyzedPerson = person
  const brainer = createBrainer({ ...config, aiDailyLimit: 1000, openRouterApiKey: 'fixture' }, {
    async fetcher(url, options) {
      const json = new URL(url).pathname.endsWith('/models/user')
        ? { data: [{ id: 'fixture:free', pricing: { prompt: '0', completion: '0' },
            architecture: { input_modalities: ['text'], output_modalities: ['text'] },
            supported_parameters: ['response_format'], context_length: 8000,
            benchmarks: { artificial_analysis: { intelligence_index: 1 } } }] }
        : { choices: [{ message: { content: JSON.stringify({ candidates: [analyzedPerson] }) } }] }
      if (options.body) calls.push(JSON.parse(options.body))
      return { status: 200, ok: true, json: async () => json }
    },
  })
  await brainer.start()
  t.after(() => brainer.stop())
  const queue = createResumeQueue({ ...config, brainer })
  await queue.recover()
  await queue.recover()
  assert.equal(calls.length, 1)
  const payload = JSON.parse(calls[0].messages[1].content)
  assert.equal(payload.text, resume)
  assert.equal(payload.body, undefined)
  assert.match(calls[0].messages[0].content, /overallScore/)
  const document = await ResumeDocument.findOne({ fileId: 'file_a' }).lean()
  assert.equal(document.status, 'done')
  const request = await AiRequest.findById(document.aiRequestId).lean()
  assert.equal(request.fileId, 'file_a')
  assert.deepEqual(request.output.candidates[0].sections, person.sections)
  const repaired = await Attachment.create({ emailId: duplicate._id, fileId: 'file_repaired', uid: duplicate.uid,
    partId: '2', downloadStatus: 'done', extractionStatus: 'failed' })
  await queue.recover()
  assert.equal(calls.length, 1)
  await ExtractedContent.create({ fileId: 'file_repaired', text: 'Quotation. ' + 'Product information. '.repeat(12), method: 'pdf_text' })
  await Attachment.updateOne({ _id: repaired._id }, { $set: { extractionStatus: 'extracted' } })
  await queue.recover()
  assert.equal(calls.length, 1)
  assert.equal(await ResumeDocument.countDocuments({ status: 'ignored' }), 2)
  const saved = await Candidate.findOne({ analysisVersion: RESUME_VERSION }).lean()
  assert.equal(saved.resumeProfile.overallScore, 75)
  assert.equal(saved.departmentId.toString(), departmentId.toString())
  assert.equal(saved.emailIds.length, 2)
  assert.equal((await MailAnalysis.findOne({ emailId: eligible._id })).categorySource, 'user')
  assert.equal(await MailAnalysis.countDocuments({ emailId: { $in: [tooOld._id, tooNew._id] }, analysisVersion: RESUME_VERSION }), 0)

  const listConfig = { ...config, resumeOnly: true }
  assert.equal((await candidates(listConfig, { skill: 'plc', minScore: '75' })).total, 1)
  assert.equal((await candidates(listConfig, { skill: 'PLC.*' })).total, 0)
  assert.equal((await candidates(listConfig, { minScore: '76' })).total, 0)
  const ranked = await rankCandidates({ ...listConfig, brainer: {
    async run(input) {
      assert.equal(input.task, 'rank_resumes')
      assert.equal(input.context.candidates.length, 1)
      assert.equal(input.context.candidates[0].name, undefined)
      assert.equal(input.context.candidates[0].sections.experience.score, 74)
      return { output: { ranking: [{ id: saved.id ?? String(saved._id), score: 87, reason: 'Controls experience' }] } }
    },
  } }, { role: 'PLC commissioning' })
  assert.equal(ranked.ranking[0].name, person.name)
  assert.equal((await Candidate.findById(saved._id)).resumeProfile.overallScore, 75)

  const preview = await resetLegacyAi(false)
  assert.equal(preview.applied, false)
  assert.equal(preview.generatedCandidateProfiles, 1)
  assert.equal(await Candidate.countDocuments(), 3)
  await resetLegacyAi(true)
  assert.equal(await Candidate.countDocuments(), 2)
  assert.equal(await AiRequest.countDocuments(), 1)
  const corrected = await Candidate.findOne({ sourceKey: 'legacy-manual' }).lean()
  assert.equal(corrected.departmentId.toString(), departmentId.toString())
  assert.equal(corrected.rating, undefined)
  assert.equal(corrected.skills, undefined)
  assert.equal(await Email.countDocuments(), 4)
  assert.equal(await ExtractedContent.countDocuments(), 5)
  assert.equal((await MailAnalysis.findOne({ emailId: eligible._id })).categorySource, 'user')
  await Candidate.collection.updateOne({ _id: saved._id }, { $set: { rating: 7.5, ratingBreakdown: { skills: 5 } } })
  await Email.collection.updateOne({ _id: eligible._id }, { $set: { aiQueuedAt: new Date() } })
  await Candidate.collection.createIndex({ departmentId: 1, rating: -1 })
  assert.equal((await pruneAiSchema(false)).documentsWithRetiredFields.candidates, 1)
  await pruneAiSchema(true)
  assert.equal((await pruneAiSchema(false)).oldRatingIndexPresent, false)
  assert.equal((await Candidate.collection.findOne({ _id: saved._id })).rating, undefined)
  assert.equal((await Candidate.findById(saved._id)).resumeProfile.overallScore, 75)
  assert.equal((await Email.findById(eligible._id)).bodyText, 'INBOX BODY MUST NEVER BE SENT')
  const nonResumeMail = await mail(5, '2026-01-05T15:00:00Z')
  await part(nonResumeMail, 'file_b', '1')
  const server = createApp('http://localhost:5173', { ...listConfig, brainer, aiQueue: queue }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  await backfillResumeEligibility()
  const countResumes = async () => {
    const res = await fetch(base + '/ai/score-resumes')
    assert.equal(res.status, 200)
    const { total, scored, failed, pending } = await res.json()
    return { total, scored, failed, pending }
  }
  assert.deepEqual(await countResumes(), { total: 2, scored: 1, failed: 0, pending: 1 })
  const response = await fetch(base + '/ai/score-resumes', { method: 'POST' })
  assert.equal(response.status, 202)
  const job = await response.json()
  assert.equal(job.from, '2025-11-30T18:30:00.000Z')
  assert.equal(job.until, '2026-01-31T18:30:00.000Z')
  await queue.recover()
  assert.equal(calls.length, 2)
  assert.equal(await ResumeDocument.countDocuments({ status: 'done' }), 2)
  assert.equal(await AiRequest.countDocuments({ fileId: 'file_old' }), 0)
  assert.equal(await AiRequest.countDocuments({ fileId: 'file_new' }), 1)
  assert.ok((await MailAccount.findById(account._id)).resumeScoring.completedAt)
  const dashboard = await analysisStats({ ...listConfig, brainer }, account._id, now())
  assert.deepEqual(dashboard.categoryCounts, { resume: 3, others: 1 })
  assert.equal(dashboard.ai.done, 4)
  assert.equal(dashboard.ai.pending, 0)
  assert.deepEqual(await countResumes(), { total: 2, scored: 2, failed: 0, pending: 0 })
  assert.ok(dashboard.ai.scoreRun.completedAt)
  assert.equal(dashboard.byDepartment.reduce((sum, row) => sum + row.count, 0), 2)
  assert.equal((await MailAnalysis.findOne({ emailId: tooOld._id }).lean()), null)
  await queue.scorePreviousTwoMonths()
  await queue.recover()
  assert.equal(calls.length, 2)
  await Candidate.updateOne({ _id: saved._id }, { $set: { 'resumeProfile.overallScore': 49, priority: 'worth_a_look' } })
  assert.equal((await refreshLowResumePriorities()).modifiedCount, 1)
  const migrated = await Candidate.findById(saved._id).lean()
  assert.equal(migrated.resumeProfile.overallScore, 49)
  assert.equal(migrated.priority, 'low')

  await ResumeDocument.create({ accountId: account._id, fileId: 'file_old', status: 'done' })
  await Candidate.updateOne({ _id: saved._id }, { $set: { isViewed: true } })
  const department = await Department.create({ name: 'Controls', requiredSkills: ['SCADA'], isActive: true })
  analyzedPerson = { ...person, overallScore: 88, departmentId: String(department._id),
    sections: { ...person.sections, skills: { ...section, items: ['SCADA'] } } }
  const reanalysisUrl = base + '/ai/reanalyze-resumes'
  assert.equal((await fetch(reanalysisUrl, { method: 'POST' })).status, 202)
  await queue.recover()
  const progress = (await (await fetch(reanalysisUrl)).json()).job
  assert.ok(progress.completedAt)
  assert.deepEqual([progress.total, progress.done, progress.failed], [3, 3, 0])
  assert.equal(calls.length, 5)
  assert.ok(calls.slice(2).every(call => JSON.parse(call.messages[1].content).departments[0].requiredSkills.includes('SCADA')))
  assert.equal(await AiRequest.countDocuments({ fileId: 'file_old' }), 1)
  const updated = await Candidate.findById(saved._id).lean()
  assert.equal(updated.resumeProfile.overallScore, 88)
  assert.deepEqual(updated.skills, ['SCADA'])
  assert.equal(String(updated.departmentId), String(departmentId))
  assert.equal(updated.isViewed, true)
  assert.equal(await Candidate.countDocuments({ analysisVersion: RESUME_VERSION, departmentId: department._id }), 2)
  await queue.stop()

  const first = await mail(6, '2025-12-22T15:00:00Z')
  const second = await mail(7, '2025-12-23T15:00:00Z')
  await Promise.all([part(first, 'file_parallel_a', '1'), part(second, 'file_parallel_b', '1'),
    ExtractedContent.insertMany(['file_parallel_a', 'file_parallel_b'].map(fileId => ({ fileId, text: resume, method: 'pdf_text' })))])
  const started = new Set()
  const bothStarted = Promise.withResolvers()
  const release = Promise.withResolvers()
  const scoring = createResumeQueue({ ...config, brainer: {
    async run({ fileId }) {
      started.add(fileId)
      if (started.size === 2) bothStarted.resolve()
      await release.promise
      return { output: { candidates: [person] }, requestId: new mongoose.Types.ObjectId() }
    },
  } })
  const run = scoring.recover()
  try {
    await Promise.race([bothStarted.promise, delay(10000, undefined, { ref: false })])
    assert.deepEqual(started, new Set(['file_parallel_a', 'file_parallel_b']))
  } finally {
    release.resolve()
    await run
    await scoring.stop()
  }
  assert.equal(await ResumeDocument.countDocuments({
    fileId: { $in: [...started] }, status: 'done',
  }), 2)
  const failed = await mail(8, '2025-12-24T15:00:00Z')
  await part(failed, 'file_failed', '1')
  await ResumeDocument.create({ accountId: account._id, fileId: 'file_failed', status: 'failed' })
  assert.deepEqual(await countResumes(), { total: 5, scored: 4, failed: 1, pending: 0 })
})
