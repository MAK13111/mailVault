import { randomUUID } from 'node:crypto'
import { setInterval, clearInterval } from 'node:timers'
import MailAccount from '../mailbox/mail-account.model.js'
import Email from '../mail/email.model.js'
import Attachment from '../attachment/attachment.model.js'
import ExtractedContent from '../attachment/extracted-content.model.js'
import Candidate from '../candidate/candidate.model.js'
import MailAnalysis from '../category/mail-analysis.model.js'
import Department from '../department/department.model.js'
import ResumeDocument from './resume-document.model.js'
import { fail } from '../../middlewares/api.js'
import { accountId } from '../mailbox/mailbox.service.js'
import { currentAndPreviousCalendarMonth, previousCalendarMonth } from '../../utils/dates.js'
import { RESUME_VERSION } from '../brainer/prompts.js'
import { isResume } from '../../utils/resume-screen.js'
import { attachmentsFinished, readyMail } from './rules.js'
import { writeManualCategory } from '../category/category.service.js'
import { nameKey, profileFields } from './resume-profiles.service.js'
import { reanalyzeDocuments } from './resume-reanalysis.service.js'

const leaseMs = 20 * 60 * 1000
const scoringWorkers = 3
const globalHold = new Set(['DAILY_LIMIT', 'RATE_LIMITED', 'INVALID_API_KEY', 'NO_FREE_MODEL', 'AI_DISABLED'])
const retryable = new Set([...globalHold, 'RETRY_LATER', 'PROVIDER_ERROR'])
const scoringIdle = { $or: [{ resumeScoring: { $exists: false } }, { 'resumeScoring.completedAt': { $exists: true } }] }
const reanalysisIdle = { $or: [{ resumeReanalysis: { $exists: false } }, { 'resumeReanalysis.completedAt': { $exists: true } }] }

async function saveProfiles(mail, fileId, people) {
  const source = [mail.accountId, fileId, RESUME_VERSION].join('@')
  const related = await Attachment.distinct('emailId', { fileId })
  const owned = await Email.distinct('_id', { _id: { $in: related }, accountId: mail.accountId })
  const corrections = await Candidate.find({
    fileId, emailIds: { $in: owned }, departmentSource: 'user', analysisVersion: { $ne: RESUME_VERSION },
  }).select('name departmentId isViewed').sort({ _id: -1 }).lean()
  for (const [index, person] of people.entries()) {
    const manual = corrections.find(row => nameKey(row.name) && nameKey(row.name) === nameKey(person.name))
    await Candidate.updateOne({ sourceKey: source + '#' + (index + 1) }, {
      $setOnInsert: {
        ...profileFields(person), fileId, analysisVersion: RESUME_VERSION,
        departmentId: manual ? manual.departmentId : person.departmentId,
        departmentSource: manual ? 'user' : 'ai', isViewed: manual?.isViewed ?? false,
      },
      $addToSet: { emailIds: mail._id }, $min: { receivedAt: mail.receivedAt },
    }, { upsert: true, runValidators: true })
  }
}

async function linkResume(mail, fileId) {
  await Candidate.updateMany({ fileId, analysisVersion: RESUME_VERSION,
    sourceKey: { $regex: '^' + mail.accountId + '@' } }, { $addToSet: { emailIds: mail._id } })
  return { resume: true }
}

async function screenAttachment(mail, fileId, config) {
  const match = { accountId: mail.accountId, fileId }
  const saved = await ResumeDocument.findOne(match).lean()
  if (saved?.status === 'done') return linkResume(mail, fileId)
  if (saved?.status === 'ignored') return {}
  if (saved?.status === 'failed') return { error: saved.error }
  const extracted = await ExtractedContent.findOne({ fileId }).select('text').lean()
  if (!isResume(extracted?.text)) {
    await ResumeDocument.updateOne(match, { $setOnInsert: { status: 'ignored' } }, { upsert: true })
    return {}
  }
  const owner = randomUUID()
  try {
    await ResumeDocument.findOneAndUpdate({ ...match, status: 'processing', leaseUntil: { $lt: new Date() } },
      { $set: { status: 'processing', owner, leaseUntil: new Date(Date.now() + leaseMs) } }, { upsert: true })
  } catch (error) {
    if (error.code !== 11000) throw error
    return { error: 'RETRY_LATER' }
  }
  const claim = { ...match, owner, status: 'processing' }
  try {
    const departments = await Department.find({ isActive: true }).sort({ _id: 1 }).lean()
    const { output, requestId } = await config.brainer.run({ task: 'analyze_resume_document', emailId: mail._id, ...match,
      context: { text: extracted.text, departments, industries: config.resumeIndustries } })
    if (!await ResumeDocument.exists(claim)) return { error: 'RETRY_LATER' }
    await saveProfiles(mail, fileId, output.candidates)
    await ResumeDocument.updateOne(claim, { $set: { status: 'done', aiRequestId: requestId, analyzedAt: config.now?.() ?? new Date() },
      $unset: { error: '', owner: '', leaseUntil: '' } })
    return { resume: true }
  } catch (error) {
    const code = /^[A-Z_]+$/.test(error.code || '') ? error.code : 'ANALYSIS_ERROR'
    if (!retryable.has(code)) {
      await ResumeDocument.updateOne(claim, { $set: { status: 'failed', error: code }, $unset: { owner: '', leaseUntil: '' } })
    } else {
      await ResumeDocument.deleteOne(claim)
    }
    return { error: code }
  }
}

async function processResumeMail(mail, screenFile) {
  const attachments = await Attachment.find({ emailId: mail._id }).select('fileId downloadStatus extractionStatus').lean()
  if (!attachmentsFinished(attachments)) return
  const files = [...new Set(attachments.filter(row => row.extractionStatus === 'extracted' && row.fileId).map(row => row.fileId))]
  const analyzedFiles = []
  let error
  for (const file of files) {
    const result = await screenFile(mail, file)
    if (result.resume) analyzedFiles.push(file)
    if (result.error && (!error || retryable.has(result.error))) error = result.error
    if (globalHold.has(result.error)) break
  }
  const status = error ? (retryable.has(error) ? 'pending' : 'failed') : 'done'
  const fields = { status, analysisVersion: RESUME_VERSION, analyzedFiles, screenedFiles: files, error: error || '', analyzedAt: new Date() }
  await MailAnalysis.updateOne({ emailId: mail._id }, { $set: fields }, { upsert: true })
  if (analyzedFiles.length) {
    await MailAnalysis.updateOne({ emailId: mail._id, categorySource: { $ne: 'user' } },
      { $set: { category: 'resume', categorySource: 'rule', needsReview: false } })
  } else if (!error) {
    await MailAnalysis.updateOne({ emailId: mail._id, categorySource: { $ne: 'user' } },
      { $set: { category: 'others', categorySource: 'rule', needsReview: false }, $unset: { reason: '', confidence: '' } })
  }
  return error
}

function createResumeQueue(config) {
  const now = config.now || (() => new Date())
  let running
  let timer
  let stopped = false

  async function scoreMails(rows) {
    const activeFiles = new Map()
    let index = 0
    let halted = false

    async function screenFile(mail, fileId) {
      const active = activeFiles.get(fileId)
      if (active) {
        const result = await active
        return result.resume ? linkResume(mail, fileId) : result
      }
      const result = screenAttachment(mail, fileId, config)
      activeFiles.set(fileId, result)
      try { return await result } finally { activeFiles.delete(fileId) }
    }

    async function work() {
      try {
        while (!halted && !stopped && index < rows.length && !config.brainer.pauseReason?.()) {
          if (globalHold.has(await processResumeMail(rows[index++], screenFile))) halted = true
        }
      } catch (error) {
        halted = true
        throw error
      }
    }

    const workers = Array.from({ length: Math.min(scoringWorkers, rows.length) }, work)
    const results = await Promise.allSettled(workers)
    const failure = results.find(result => result.status === 'rejected')
    if (failure) throw failure.reason
  }

  function pendingMails(account, span) {
    return Email.aggregate([
      { $match: { ...readyMail, accountId: account, receivedAt: span } },
      { $project: { accountId: 1, receivedAt: 1 } },
      { $lookup: { from: 'mail_analysis', localField: '_id', foreignField: 'emailId', as: 'analysis',
        pipeline: [{ $match: { analysisVersion: RESUME_VERSION, status: { $in: ['done', 'failed'] } } },
          { $project: { screenedFiles: 1 } }] } },
      { $lookup: { from: 'attachments', localField: '_id', foreignField: 'emailId', as: 'extracted',
        pipeline: [{ $match: { extractionStatus: 'extracted', fileId: { $type: 'string' } } }, { $project: { fileId: 1 } }] } },
      { $match: { $or: [
        { 'analysis.0': { $exists: false } },
        { $expr: { $not: [{ $setIsSubset: ['$extracted.fileId', { $ifNull: [{ $first: '$analysis.screenedFiles' }, []] }] }] } },
      ] } },
      { $project: { accountId: 1, receivedAt: 1 } },
      { $sort: { receivedAt: -1, _id: -1 } },
    ])
  }

  async function scan() {
    const account = await accountId(config)
    if (!account || stopped) return
    const { resumeScoring, resumeReanalysis } = await MailAccount.findById(account).select('resumeScoring resumeReanalysis').lean() || {}
    if (resumeReanalysis && !resumeReanalysis.completedAt) {
      await reanalyzeDocuments(account, resumeReanalysis, config, {
        leaseMs: 60 * 60 * 1000, stopped: () => stopped, globalHold, retryable, now,
      })
      return
    }
    const job = resumeScoring?.startedAt && !resumeScoring.completedAt ? resumeScoring : null
    const span = job ? { $gte: job.from, $lt: job.until } : previousCalendarMonth(now())
    if (config.brainer.pauseReason?.()) return
    await scoreMails(await pendingMails(account, span))
    if (job && !stopped && !(await pendingMails(account, span).limit(1)).length) {
      await MailAccount.updateOne({ _id: account, 'resumeScoring.startedAt': job.startedAt },
        { $set: { 'resumeScoring.completedAt': now() } })
    }
  }

  async function scorePreviousTwoMonths() {
    if (!config.aiEnabled || !config.aiBackfillApproved) throw fail('AI_PAUSED')
    const account = await accountId(config)
    if (!account) throw fail('NOT_FOUND')
    const startedAt = now()
    const span = currentAndPreviousCalendarMonth(startedAt)
    const job = { from: span.$gte, until: span.$lt, startedAt }
    await MailAccount.updateOne({ _id: account, $and: [scoringIdle, reanalysisIdle] }, { $set: { resumeScoring: job } })
    const saved = await MailAccount.findById(account).select('resumeScoring resumeReanalysis').lean()
    if (saved?.resumeReanalysis && !saved.resumeReanalysis.completedAt) throw fail('AI_JOB_RUNNING')
    if (!saved?.resumeScoring) throw fail('NOT_FOUND')
    scheduleRun()
    return saved.resumeScoring
  }

  async function reanalyzeAll() {
    if (!config.aiEnabled || !config.aiBackfillApproved) throw fail('AI_PAUSED')
    const account = await accountId(config)
    if (!account) throw fail('NOT_FOUND')
    const job = { id: randomUUID(), startedAt: now() }
    const updated = await MailAccount.findOneAndUpdate({ _id: account, $and: [scoringIdle, reanalysisIdle] },
      { $set: { resumeReanalysis: job } }, { returnDocument: 'after' }).select('resumeReanalysis').lean()
    if (!updated) {
      const saved = await MailAccount.findById(account).select('resumeReanalysis').lean()
      if (!saved) throw fail('NOT_FOUND')
      if (saved.resumeReanalysis && !saved.resumeReanalysis.completedAt) return saved.resumeReanalysis
      throw fail('AI_JOB_RUNNING')
    }
    scheduleRun()
    return updated.resumeReanalysis
  }

  function scheduleRun() {
    if (running) void running.then(recover)
    else void recover()
  }

  function recover() {
    if (!config.aiEnabled || !config.aiBackfillApproved || stopped) return Promise.resolve()
    if (!running) running = scan().catch(() => console.error('Resume queue will retry after recovery.'))
      .finally(() => { running = undefined })
    return running
  }

  function start() {
    if (config.aiEnabled && config.aiBackfillApproved && !timer && !stopped) {
      timer = setInterval(recover, 30000)
      timer.unref?.()
    }
    return recover()
  }

  async function stop() {
    stopped = true
    clearInterval(timer)
    await running
  }

  async function retryFailed() {
    if (!config.aiEnabled || !config.aiBackfillApproved) return 0
    if (await config.brainer?.dailyLimitReached?.()) throw fail('DAILY_LIMIT')
    const account = await accountId(config)
    if (!account) return 0
    if (!account) return 0
    const { resumeScoring } = await MailAccount.findById(account).select('resumeScoring').lean() || {}
    const span = resumeScoring ? { $gte: resumeScoring.from, $lt: resumeScoring.until } : previousCalendarMonth(now())
    const ids = await Email.distinct('_id', { ...readyMail, accountId: account, receivedAt: span })
    const files = await Attachment.distinct('fileId', { emailId: { $in: ids }, extractionStatus: 'extracted' })
    await ResumeDocument.deleteMany({ accountId: account, fileId: { $in: files }, status: 'failed' })
    const result = await MailAnalysis.updateMany({ emailId: { $in: ids }, analysisVersion: RESUME_VERSION, status: 'failed' },
      { $set: { status: 'pending', error: '' } })
    if (resumeScoring && result.modifiedCount) {
      await MailAccount.updateOne({ _id: account, 'resumeScoring.startedAt': resumeScoring.startedAt },
        { $unset: { 'resumeScoring.completedAt': '' } })
    }
    void recover()
    return result.modifiedCount
  }

  function correctCategory(emailId, category) {
    return writeManualCategory(config, emailId, category)
  }

  return { start, recover, stop, enqueue: () => { void recover() }, retryFailed, correctCategory, scorePreviousTwoMonths, reanalyzeAll }
}
export { createResumeQueue }
