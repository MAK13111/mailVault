const Email = require('../mail/email.model')
const MailAnalysis = require('./mail-analysis.model')
const { accountId } = require('../mailbox/mailbox.service')
const { fail, pageOf } = require('../../../middleware/api')
const { option, checkBody, pageResults } = require('../../utils/analysis-input')
const { RESUME_VERSION } = require('../../../utils/brainer/prompts')

const categories = ['resume', 'others']

function matchMails(account) {
  return [
    { $match: { accountId: account, direction: 'received' } },
    { $lookup: { from: 'mail_analysis', localField: '_id', foreignField: 'emailId', as: 'analysis',
      pipeline: [{ $project: { _id: 0, category: 1, status: 1, categorySource: 1, confidence: 1, needsReview: 1,
        reason: 1, error: 1, analyzedAt: 1, analysisVersion: 1 } }] } },
    { $set: { analysis: { $first: '$analysis' } } },
    { $set: { 'analysis.category': { $cond: [
      { $or: [
        { $in: ['$analysis.category', ['joining_letter', 'joining_proposal']] },
        { $and: [
          { $eq: ['$analysis.status', 'done'] },
          { $eq: ['$analysis.analysisVersion', RESUME_VERSION] },
          { $eq: [{ $ifNull: ['$analysis.category', null] }, null] },
        ] },
      ] }, 'others', '$analysis.category',
    ] } } },
  ]
}

async function categorized(config, query) {
  const page = pageOf(query, ['page', 'category', 'needsReview', 'q'])
  const category = option(query.category, categories)
  const review = query.needsReview
  if (review !== undefined && !['true', 'false'].includes(review)) throw fail('INVALID_INPUT')
  if (query.q !== undefined && typeof query.q !== 'string') throw fail('INVALID_INPUT')
  const account = await accountId(config)
  if (!account) return { page, total: 0, items: [] }
  const filter = { 'analysis.category': category ?? { $in: categories } }
  if (review === 'true') filter['analysis.needsReview'] = true
  if (review === 'false') filter['analysis.needsReview'] = { $ne: true }
  const text = query.q?.trim()
  if (text) {
    const literal = new RegExp(text.replace(/[.*+?^{}()|[\]\\$]/g, '\\$&'), 'i')
    filter.$or = ['subject', 'fromName', 'fromEmail', 'messageId'].map(key => ({ [key]: literal }))
  }
  return pageResults(Email, [...matchMails(account), { $match: filter }, {
    $project: { subject: 1, fromName: 1, fromEmail: 1, receivedAt: 1, folder: 1, analysis: 1 },
  }], { receivedAt: -1, _id: -1 }, page, ({ _id, ...row }) => ({ id: String(_id), ...row }))
}

async function writeManualCategory(config, emailId, category) {
  const account = await accountId(config)
  if (!account || !await Email.exists({ _id: emailId, accountId: account, direction: 'received' })) return null
  return MailAnalysis.findOneAndUpdate({ emailId }, {
    $setOnInsert: { status: 'pending' },
    $set: { category, categorySource: 'user', needsReview: false },
    $unset: { confidence: '', reason: '' },
  }, { upsert: true, returnDocument: 'after', runValidators: true })
}

async function correctCategory(config, id, body) {
  checkBody(body, ['category'])
  if (!categories.includes(body.category)) throw fail('INVALID_INPUT')
  const analysis = config.aiQueue
    ? await config.aiQueue.correctCategory(id, body.category)
    : await writeManualCategory(config, id, body.category)
  if (!analysis) throw fail('NOT_FOUND')
  return { emailId: String(analysis.emailId), category: analysis.category, status: analysis.status,
    categorySource: analysis.categorySource, needsReview: analysis.needsReview }
}

async function mailStats(account, startDate, scope) {
  const status = { $ifNull: ['$analysis.status', 'pending'] }
  const analysisStatus = scope ? { $cond: [{ $eq: ['$analysis.analysisVersion', RESUME_VERSION] }, status, 'pending'] } : status
  const groups = { statuses: [...(scope ? [{ $match: scope }] : []), { $group: { _id: analysisStatus, count: { $sum: 1 } } }] }
  if (startDate) Object.assign(groups, {
    categories: [
      { $match: { 'analysis.category': { $in: categories } } },
      { $group: { _id: '$analysis.category', total: { $sum: 1 },
        needsReview: { $sum: { $cond: ['$analysis.needsReview', 1, 0] } } } },
    ],
    trend: [
      { $match: { receivedAt: { $gte: startDate }, 'analysis.category': { $in: categories } } },
      { $group: { _id: {
        date: { $dateToString: { date: '$receivedAt', format: '%Y-%m-%d', timezone: 'Asia/Kolkata' } },
        category: '$analysis.category',
      }, count: { $sum: 1 } } },
    ],
  })
  if (!account) return { statuses: [], categories: [], trend: [] }
  const [result] = await Email.aggregate([...matchMails(account), { $facet: groups }])
  return result
}

module.exports = { categorized, correctCategory, writeManualCategory, matchMails, categories, mailStats }
