import Email from '../mail/email.model.js'
import ExtractedContent from '../attachment/extracted-content.model.js'
import MailAccount from '../mailbox/mail-account.model.js'
import { archiveAccounts } from '../mailbox/mailbox.service.js'
import { currentAndPreviousCalendarMonth } from '../../utils/dates.js'
import { isResume } from '../../utils/resume-screen.js'
import { scoringRun } from './resume.service.js'
import { readyMail } from './rules.js'

const batchSize = 50

async function backfillResumeEligibility() {
  const missing = { resumeEligible: { $exists: false } }
  const documents = ExtractedContent.find(missing).select('text').lean().cursor({ batchSize })
  let updates = []
  for await (const { _id, text } of documents) {
    updates.push({ updateOne: { filter: { _id, ...missing }, update: { $set: { resumeEligible: isResume(text) } } } })
    if (updates.length === batchSize) {
      await ExtractedContent.bulkWrite(updates)
      updates = []
    }
  }
  if (updates.length) await ExtractedContent.bulkWrite(updates)
}

async function resumeCounts(account, from, until) {
  const empty = { total: 0, scored: 0, failed: 0 }
  if (!account) return empty
  const [counts] = await Email.aggregate([
    { $match: { ...readyMail, accountId: account, receivedAt: { $gte: from, $lt: until } } },
    { $project: { accountId: 1 } },
    { $lookup: { from: 'attachments', localField: '_id', foreignField: 'emailId', as: 'files',
      pipeline: [{ $match: { downloadStatus: 'done', fileId: { $type: 'string' } } },
        { $project: { fileId: 1, extractionStatus: 1 } }] } },
    { $unwind: '$files' },
    { $group: { _id: { accountId: '$accountId', fileId: '$files.fileId' },
      ready: { $max: { $eq: ['$files.extractionStatus', 'extracted'] } } } },
    { $lookup: { from: 'resume_documents', localField: '_id.fileId', foreignField: 'fileId', as: 'resume',
      let: { account: '$_id.accountId' },
      pipeline: [{ $match: { $expr: { $eq: ['$accountId', '$$account'] } } }, { $project: { status: 1 } }] } },
    { $set: { status: { $first: '$resume.status' } } },
    { $lookup: { from: 'extracted_contents', localField: '_id.fileId', foreignField: 'fileId', as: 'extracted',
      pipeline: [{ $project: { resumeEligible: 1 } }] } },
    { $match: { $or: [
      { status: { $in: ['processing', 'done', 'failed'] } },
      { status: null, ready: true, 'extracted.resumeEligible': true },
    ] } },
    { $group: { _id: null, total: { $sum: 1 },
      scored: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } },
      failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
    } },
    { $project: { _id: 0 } },
  ])
  return counts ?? empty
}

async function resumeScoringStatus(config) {
  const account = await archiveAccounts(config)
  const job = config.archiveMailboxes ? null : await scoringRun(account)
  const range = currentAndPreviousCalendarMonth(config.now?.())
  const from = job?.from ?? range.$gte
  const until = job?.until ?? range.$lt
  const [counts, combinedActive] = await Promise.all([
    resumeCounts(account, from, until),
    config.archiveMailboxes && account && MailAccount.exists({
      _id: account, 'resumeScoring.startedAt': { $exists: true }, 'resumeScoring.completedAt': { $exists: false },
    }),
  ])
  const active = Boolean(combinedActive || (job && !job.completedAt))
  return { job, active, from, until, ...counts, pending: counts.total - counts.scored - counts.failed }
}

export { backfillResumeEligibility, resumeScoringStatus }
