const { Types } = require('mongoose')
const { Email, Candidate, Department, AiRequest, MailAccount } = require('../models')
const { accountId } = require('../src/modules/mailbox/mailbox.service')
const { fail, pageOf } = require('../middleware/api')
const { kolkataDate, currentAndPreviousCalendarMonth, previousCalendarMonth, parseRange } = require('../utils/dates')

const { RESUME_VERSION } = require('../utils/brainer/prompts')
const { mask } = require('../src/modules/brainer/mask')

const categories = ['resume', 'others']
const priorities = ['view_first', 'worth_a_look', 'low', 'not_rated']
const workModes = ['onsite', 'hybrid', 'remote', 'not_stated']
const day = 86400000

function countsFor(keys) {
  return Object.fromEntries(keys.map(key => [key, 0]))
}

function option(value, valid) {
  if (value === undefined || value === 'all') return
  if (!valid.includes(value)) throw fail('INVALID_INPUT')
  return value
}

function objectId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) throw fail('INVALID_INPUT')
  return new Types.ObjectId(value)
}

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

function visibleCandidates(account, filter = {}, receivedAt) {
  return [
    { $match: filter },
    { $lookup: { from: 'emails', localField: 'emailIds', foreignField: '_id', as: 'visibleEmails',
      let: { candidateVersion: { $ifNull: ['$analysisVersion', null] } },
      pipeline: [
        ...(receivedAt ? [{ $match: { receivedAt } }] : []),
        ...matchMails(account),
        { $match: { 'analysis.category': 'resume', $expr: { $eq: [{ $ifNull: ['$analysis.analysisVersion', null] }, '$$candidateVersion'] } } },
        { $project: { receivedAt: 1 } },
      ] } },
    { $match: { 'visibleEmails.0': { $exists: true } } },
    { $set: { emailIds: '$visibleEmails._id', receivedAt: { $max: '$visibleEmails.receivedAt' } } },
    { $unset: 'visibleEmails' },
  ]
}

function withDepartment() {
  return [
    { $lookup: { from: 'departments', localField: 'departmentId', foreignField: '_id', as: 'department',
      pipeline: [{ $project: { name: 1, isActive: 1 } }] } },
    { $set: { department: { $first: '$department' } } },
  ]
}

function candidateRecord(row) {
  const { _id, department, ...fields } = row
  return { ...fields, id: String(_id),
    department: department ? { id: String(department._id), name: department.name, isActive: department.isActive } : null }
}

async function pageResults(model, stages, order, page, format) {
  const [result] = await model.aggregate([...stages, { $facet: {
    count: [{ $count: 'total' }],
    items: [{ $sort: order }, { $skip: (page - 1) * 25 }, { $limit: 25 }],
  } }])
  return { page, total: result?.count[0]?.total || 0, items: (result?.items || []).map(format) }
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

function receivedRange({ from, to }) {
  const start = from === undefined ? null : parseRange({ from, to: from })
  const end = to === undefined ? null : parseRange({ from: to, to })
  if ((from !== undefined && !start?.dateFrom) || (to !== undefined && !end?.dateTo) ||
    (start && end && start.dateFrom > end.dateTo)) throw fail('INVALID_INPUT', 'Choose a valid received date range')
  return start || end ? { ...(start && { $gte: start.dateFrom }), ...(end && { $lte: end.dateTo }) } : undefined
}

async function candidates(config, query) {
  const page = pageOf(query, ['page', 'department', 'priority', 'workMode', 'sort', 'skill', 'minScore', 'from', 'to'])
  const priority = option(query.priority, priorities)
  const workMode = option(query.workMode, workModes)
  if (query.sort !== undefined && !['rating', 'recent'].includes(query.sort)) throw fail('INVALID_INPUT')
  const receivedAt = receivedRange(query)
  const filter = config.resumeOnly ? { analysisVersion: RESUME_VERSION } : {}
  if (query.skill !== undefined) {
    if (typeof query.skill !== 'string' || !query.skill.trim() || query.skill.length > 100) throw fail('INVALID_INPUT')
    const text = query.skill.trim()
    const literal = new RegExp(text.replace(/[.*+?^{}()|[\]\\$]/g, '\\$&'), 'i')
    filter.skills = literal
  }
  if (query.minScore !== undefined) {
    const value = Number(query.minScore)
    if (typeof query.minScore !== 'string' || String(value) !== query.minScore ||
      !Number.isInteger(value) || value < 1 || value > 100) throw fail('INVALID_INPUT')
    filter['resumeProfile.overallScore'] = { $gte: value }
  }
  if (priority) filter.priority = priority
  if (workMode) filter.workMode = workMode
  if (query.department !== undefined && query.department !== 'all') {
    filter.departmentId = query.department === 'unassigned' ? null : objectId(query.department)
  }
  const account = await accountId(config)
  if (!account) return { page, total: 0, items: [] }
  const order = query.sort === 'recent' ? { receivedAt: -1, _id: -1 } : { 'resumeProfile.overallScore': -1, receivedAt: -1, _id: -1 }
  return pageResults(Candidate, [...visibleCandidates(account, filter, receivedAt), ...withDepartment(),
    { $unset: ['__v', 'sourceKey'] }], order, page, candidateRecord)
}

function checkBody(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length ||
      Object.keys(body).some(key => !allowed.includes(key))) throw fail('INVALID_INPUT')
}

async function correctCategory(queue, id, body) {
  checkBody(body, ['category'])
  if (!categories.includes(body.category)) throw fail('INVALID_INPUT')
  const analysis = await queue.correctCategory(id, body.category)
  if (!analysis) throw fail('NOT_FOUND')
  return { emailId: String(analysis.emailId), category: analysis.category, status: analysis.status,
    categorySource: analysis.categorySource, needsReview: analysis.needsReview }
}

async function editCandidate(config, id, body) {
  checkBody(body, ['departmentId', 'isViewed'])
  if (Object.hasOwn(body, 'isViewed') && typeof body.isViewed !== 'boolean') throw fail('INVALID_INPUT')
  const assigning = Object.hasOwn(body, 'departmentId')
  if (assigning && body.departmentId !== null) objectId(body.departmentId)
  const account = await accountId(config)
  if (!account) throw fail('NOT_FOUND')
  const match = { _id: objectId(id) }
  const [row] = await Candidate.aggregate(visibleCandidates(account, match))
  if (!row) throw fail('NOT_FOUND')
  const changes = {}
  if (Object.hasOwn(body, 'isViewed')) changes.isViewed = body.isViewed
  if (assigning) {
    const department = body.departmentId === null ? null :
      await Department.findOne({ _id: body.departmentId, isActive: true }).lean()
    if (body.departmentId !== null && !department) throw fail('INVALID_INPUT', 'Choose an active department')
    const departmentId = department?._id ?? null
    Object.assign(changes, { departmentId, departmentSource: 'user' })
  }
  await Candidate.updateOne(match, { $set: changes }, { runValidators: true })
  const [saved] = await Candidate.aggregate([...visibleCandidates(account, match), ...withDepartment(), { $unset: ['__v', 'sourceKey'] }])
  if (!saved) throw fail('NOT_FOUND')
  return candidateRecord(saved)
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

async function rankCandidates(config, body) {
  checkBody(body, ['role'])
  if (typeof body.role !== 'string' || !body.role.trim() || body.role.length > 1500) throw fail('INVALID_INPUT')
  if (!config.aiEnabled || !config.aiBackfillApproved) throw fail('AI_PAUSED')
  const account = await accountId(config)
  if (!account) return { ranking: [] }
  const rows = await Candidate.aggregate([
    ...visibleCandidates(account, { analysisVersion: RESUME_VERSION }, currentAndPreviousCalendarMonth(config.now?.())),
    { $sort: { 'resumeProfile.overallScore': -1, _id: 1 } },
    { $project: { name: 1, experienceYears: 1, resumeProfile: 1 } },
  ])
  if (!rows.length) return { ranking: [] }
  if (rows.length > 100) throw fail('RANK_LIMIT')
  const itemLength = Math.min(120, Math.floor(12000 / (rows.length * 10)))
  const candidates = rows.map(row => ({
    id: String(row._id), experienceYears: row.experienceYears, overallScore: row.resumeProfile.overallScore,
    sections: Object.fromEntries(Object.entries(row.resumeProfile.sections).map(([key, section]) =>
      [key, { score: section.score, items: section.items.slice(0, 2).map(value => mask(value).slice(0, itemLength)) }])),
  }))
  const role = mask(body.role)
  if (!role) throw fail('INVALID_INPUT')
  const people = new Map(rows.map(row => [String(row._id), row.name]))
  let result
  try {
    result = await config.brainer.run({ task: 'rank_resumes', context: { role, candidates } })
  } catch {
    throw fail('AI_PAUSED')
  }
  return { ranking: result.output.ranking.map(row => ({ ...row, name: people.get(row.id) ?? null })) }
}

module.exports = { rankCandidates, categorized, candidates, correctCategory, editCandidate, aiStatus, analysisStats }
