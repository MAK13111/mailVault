const AiRequest = require('../brainer/ai-request.model')
const Candidate = require('../candidate/candidate.model')
const Email = require('../mail/email.model')
const MailAccount = require('../mailbox/mail-account.model')
const MailAnalysis = require('../category/mail-analysis.model')
const { RESUME_VERSION } = require('../../../utils/brainer/prompts')

async function resetLegacyAi(apply) {
  const legacy = { analysisVersion: { $ne: RESUME_VERSION } }
  const requests = { task: { $nin: ['analyze_resume_document', 'rank_resumes'] } }
  const mailGenerated = { ...legacy, categorySource: { $ne: 'user' } }
  const mailCorrected = { ...legacy, categorySource: 'user' }
  const candidatesGenerated = { ...legacy, departmentSource: { $ne: 'user' } }
  const candidatesCorrected = { ...legacy, departmentSource: 'user' }
  const checkpoints = { $or: [{ aiTrial: { $exists: true } }, { aiReanalysis: { $exists: true } }] }
  const entries = [
    ['generatedMailAnalyses', MailAnalysis, mailGenerated],
    ['manualCategoryCorrections', MailAnalysis, mailCorrected],
    ['generatedCandidateProfiles', Candidate, candidatesGenerated],
    ['manualDepartmentCorrections', Candidate, candidatesCorrected],
    ['requests', AiRequest, requests],
    ['accountCheckpoints', MailAccount, checkpoints],
  ]
  const counts = Object.fromEntries(await Promise.all(entries.map(async ([name, model, filter]) =>
    [name, await model.countDocuments(filter)])))
  if (!apply) return { applied: false, ...counts }

  await MailAnalysis.updateMany(mailCorrected, { $set: { status: 'done', needsReview: false },
    $unset: { aiRequestId: '', reason: '', confidence: '', error: '', analyzedFiles: '', screenedFiles: '', analyzedAt: '', analysisVersion: '' } })
  await Candidate.collection.updateMany(candidatesCorrected, { $set: { priority: 'not_rated' },
    $unset: { skills: '', strength: '', experienceYears: '', projectRelevance: '', candidateEmail: '', phone: '',
      departmentReason: '', rating: '', ratingBreakdown: '', ratingReason: '', ratedAt: '', resumeProfile: '',
      workMode: '', workLocation: '', fieldWork: '', isUnreadable: '' } })
  await MailAnalysis.deleteMany(mailGenerated)
  await Candidate.deleteMany(candidatesGenerated)
  await AiRequest.deleteMany(requests)
  await MailAccount.collection.updateMany(checkpoints, { $unset: { aiTrial: '', aiReanalysis: '' } })
  await Email.collection.updateMany({ aiQueuedAt: { $exists: true } }, { $unset: { aiQueuedAt: '' } })
  return { applied: true, ...counts }
}

module.exports = { resetLegacyAi }
