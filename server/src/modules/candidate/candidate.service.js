const { Types } = require('mongoose')
const Candidate = require('./candidate.model')
const Department = require('../department/department.model')
const { accountId } = require('../mailbox/mailbox.service')
const { matchMails } = require('../category/category.service')
const { mask } = require('../brainer/mask')
const { fail, pageOf } = require('../../../middleware/api')
const { parseRange, currentAndPreviousCalendarMonth } = require('../../../utils/dates')
const { RESUME_VERSION } = require('../../../utils/brainer/prompts')
const { option, checkBody, pageResults } = require('../../utils/analysis-input')

const priorities = ['view_first', 'worth_a_look', 'low', 'not_rated']
const workModes = ['onsite', 'hybrid', 'remote', 'not_stated']

function objectId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) throw fail('INVALID_INPUT')
  return new Types.ObjectId(value)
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

module.exports = { candidates, editCandidate, rankCandidates, visibleCandidates, withDepartment, priorities }
