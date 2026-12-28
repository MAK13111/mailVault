import { randomUUID } from 'node:crypto'
import Attachment from '../attachment/attachment.model.js'
import ExtractedContent from '../attachment/extracted-content.model.js'
import Department from '../department/department.model.js'
import Email from '../mail/email.model.js'
import MailAccount from '../mailbox/mail-account.model.js'
import { accountId } from '../mailbox/mailbox.service.js'
import ResumeDocument from './resume-document.model.js'
import { refreshProfiles } from './resume-profiles.service.js'

function scope(accountId, job) {
  return { accountId, status: 'done', $or: [{ analyzedAt: { $exists: false } }, { analyzedAt: { $lte: job.startedAt } }] }
}

async function analyzeDocument(doc, claim, job, config) {
  const emailIds = await Attachment.distinct('emailId', { fileId: doc.fileId })
  const [mail, extracted] = await Promise.all([
    Email.findOne({ _id: { $in: emailIds }, accountId: doc.accountId, direction: 'received' }).sort({ receivedAt: 1 }).lean(),
    ExtractedContent.findOne({ fileId: doc.fileId }).select('text').lean(),
  ])
  if (!mail || !extracted?.text?.trim()) return { error: 'SOURCE_UNAVAILABLE' }
  const departments = await Department.find({ isActive: true }).sort({ _id: 1 }).lean()
  let result
  try {
    result = await config.brainer.run({ task: 'analyze_resume_document', emailId: mail._id, accountId: doc.accountId,
      fileId: doc.fileId, reanalysisId: job.id, context: { text: extracted.text, departments, industries: config.resumeIndustries } })
  } catch (error) {
    if (!/^[A-Z_]+$/.test(error.code || '')) throw error
    return { error: error.code }
  }
  if (!await ResumeDocument.exists(claim)) return { error: 'RETRY_LATER' }
  if (!await refreshProfiles(mail, doc.fileId, result.output.candidates)) return { error: 'INCOMPLETE_OUTPUT' }
  return { requestId: result.requestId }
}

async function reanalyzeDocuments(account, job, config, { leaseMs, stopped, globalHold, retryable, now }) {
  const selected = scope(account, job)
  const pending = { ...selected, reanalysisId: { $ne: job.id } }
  for await (const doc of ResumeDocument.find(pending).select('accountId fileId').cursor()) {
    if (stopped() || config.brainer.pauseReason?.()) break
    const claim = { _id: doc._id, owner: randomUUID() }
    const result = await ResumeDocument.updateOne({ ...pending, _id: doc._id, leaseUntil: { $not: { $gte: new Date() } } },
      { $set: { owner: claim.owner, leaseUntil: new Date(Date.now() + leaseMs) } })
    if (!result.matchedCount) continue
    try {
      const { error, requestId } = await analyzeDocument(doc, claim, job, config)
      if (globalHold.has(error)) break
      if (retryable.has(error)) continue
      await ResumeDocument.updateOne(claim, { $set: { reanalysisId: job.id, reanalysisError: error || '',
        ...(requestId && { aiRequestId: requestId }) } })
    } finally {
      await ResumeDocument.updateOne(claim, { $unset: { owner: '', leaseUntil: '' } })
    }
  }
  if (stopped() || await ResumeDocument.exists(pending)) return
  const { total, failed } = await counts(account, job)
  await MailAccount.updateOne({ _id: account, 'resumeReanalysis.id': job.id, 'resumeReanalysis.completedAt': { $exists: false } },
    { $set: { 'resumeReanalysis.completedAt': now(), 'resumeReanalysis.total': total, 'resumeReanalysis.failed': failed } })
}

async function counts(account, job) {
  const selected = scope(account, job)
  const processed = { ...selected, reanalysisId: job.id }
  const [total, done, failed] = await Promise.all([
    ResumeDocument.countDocuments(selected), ResumeDocument.countDocuments({ ...processed, reanalysisError: '' }),
    ResumeDocument.countDocuments({ ...processed, reanalysisError: { $ne: '' } }),
  ])
  return { total, done, failed }
}

async function reanalysisStatus(config) {
  const account = await accountId(config)
  if (!account) return { job: null }
  const row = await MailAccount.findById(account).select('resumeReanalysis').lean()
  const job = row?.resumeReanalysis
  if (!job) return { job: null }
  const progress = job.completedAt ? { total: job.total, done: job.total - job.failed, failed: job.failed } : await counts(account, job)
  return { job: { ...job, ...progress } }
}

export { reanalysisStatus, reanalyzeDocuments }
