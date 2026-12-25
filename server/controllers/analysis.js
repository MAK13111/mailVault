const { Email, Candidate, AiRequest, MailAccount } = require('../models')
const { accountId } = require('../src/modules/mailbox/mailbox.service')
const { kolkataDate, previousCalendarMonth } = require('../utils/dates')

const { RESUME_VERSION } = require('../utils/brainer/prompts')
const { matchMails, categories } = require('../src/modules/category/category.service')
const { visibleCandidates, withDepartment, priorities } = require('../src/modules/candidate/candidate.service')
const day = 86400000

function countsFor(keys) {
  return Object.fromEntries(keys.map(key => [key, 0]))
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

async function scoringRun(account) {
  if (!account) return null
  const row = await MailAccount.findById(account).select('resumeScoring').lean()
  return row?.resumeScoring ?? null
}

function statusScope(config, now, run) {
  if (run) return { receivedAt: { $gte: run.from, $lt: run.until }, $or: [
    { processingStatus: 'done' }, { processingStatus: 'failed', failureStage: 'attachment' },
  ] }
  return config.resumeOnly ? { receivedAt: previousCalendarMonth(now) } : null
}

async function aiStatus(config, statuses, now = config.now?.() ?? new Date(), run) {
  const account = statuses ? null : await accountId(config)
  if (run === undefined) run = await scoringRun(account)
  const rows = statuses ?? (await mailStats(account, null, statusScope(config, now, run))).statuses
  const progress = countsFor(['pending', 'done', 'failed'])
  for (const row of rows) if (Object.hasOwn(progress, row._id)) progress[row._id] = row.count
  const start = Math.floor(+now / day) * day
  const usedToday = await AiRequest.countDocuments({ createdAt: { $gte: new Date(start), $lt: new Date(start + day) } })
  const dailyLimit = config.aiDailyLimit ?? 1000
  const reason = config.brainer?.pauseReason()
  const pauseReason = !config.aiEnabled ? 'AI_DISABLED' : config.aiHold || (usedToday >= dailyLimit ? 'DAILY_LIMIT' : reason ?? null)
  return { enabled: Boolean(config.aiEnabled), ...progress, usedToday, dailyLimit, pauseReason, ...(run && { scoreRun: run }) }
}

async function analysisStats(config, account, now) {
  const days = Array.from({ length: 7 }, (_, index) => ({
    date: kolkataDate(+now - (6 - index) * day), ...countsFor(categories),
  }))
  const startDate = new Date(days[0].date + 'T00:00:00+05:30')
  const run = await scoringRun(account)
  const [mails, groups] = await Promise.all([
    mailStats(account, startDate, statusScope(config, now, run)),
    account ? Candidate.aggregate([...visibleCandidates(account, config.resumeOnly ? { analysisVersion: RESUME_VERSION } : {}), ...withDepartment(), { $group: {
      _id: { department: { $ifNull: ['$departmentId', null] }, priority: '$priority', name: '$department.name' },
      count: { $sum: 1 }, unviewed: { $sum: { $cond: [{ $eq: ['$isViewed', true] }, 0, 1] } },
    } }]) : [],
  ])
  const categoryCounts = countsFor(categories)
  let needsReview = 0
  for (const row of mails.categories) {
    categoryCounts[row._id] = row.total
    needsReview += row.needsReview
  }
  const byDate = new Map(days.map(row => [row.date, row]))
  for (const row of mails.trend) {
    const date = byDate.get(row._id.date)
    if (date) date[row._id.category] = row.count
  }
  const priorityCounts = countsFor(priorities)
  const departments = new Map()
  let unviewedViewFirst = 0
  for (const row of groups) {
    const { department, name, priority } = row._id
    const departmentId = department ? String(department) : null
    if (!departments.has(departmentId)) departments.set(departmentId, { departmentId, name: name ?? null, count: 0 })
    departments.get(departmentId).count += row.count
    if (Object.hasOwn(priorityCounts, priority)) priorityCounts[priority] += row.count
    if (priority === 'view_first') unviewedViewFirst += row.unviewed
  }
  const ai = await aiStatus(config, mails.statuses, now, run)
  return {
    categoryCounts, perDay: days, byDepartment: [...departments.values()].sort((a, b) => (a.name || '').localeCompare(b.name || '') ||
      String(a.departmentId).localeCompare(String(b.departmentId))),
    priorityCounts, unviewedViewFirst, needsReview, failed: ai.failed, ai,
  }
}

module.exports = { aiStatus, analysisStats }
