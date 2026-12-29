import Candidate from './candidate.model.js'
import Department from '../department/department.model.js'
import { archiveAccounts } from '../mailbox/mailbox.service.js'
import { matchMails } from '../category/category.service.js'
import { mask } from '../brainer/mask.js'
import { fail } from '../../middlewares/api.js'
import { currentAndPreviousCalendarMonth } from '../../utils/dates.js'
import { RESUME_VERSION } from '../brainer/prompts.js'
import { pageResults } from '../../utils/analysis-input.js'
import { candidateQuery, objectId, priorities } from './candidate-query.validator.js'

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

function candidates(config, query) {
  return findCandidates(config, candidateQuery(query))
}

async function findCandidates(config, { page, order, filter, receivedAt }) {
  const account = await archiveAccounts(config)
  if (!account) return { page, total: 0, items: [] }
  const scope = config.resumeOnly ? { analysisVersion: RESUME_VERSION, ...filter } : filter
  return pageResults(Candidate, [...visibleCandidates(account, scope, receivedAt), ...withDepartment(),
    { $unset: ['__v', 'sourceKey'] }], order, page, candidateRecord)
}

async function editCandidate(config, id, body) {
  const assigning = Object.hasOwn(body, 'departmentId')
  const account = await archiveAccounts(config)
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
  if (!config.aiEnabled || !config.aiBackfillApproved) throw fail('AI_PAUSED')
  const account = await archiveAccounts(config)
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
  } catch (error) {
    throw fail(error.code === 'DAILY_LIMIT' ? 'DAILY_LIMIT' : 'AI_PAUSED')
  }
  return { ranking: result.output.ranking.map(row => ({ ...row, name: people.get(row.id) ?? null })) }
}
export { candidates, findCandidates, editCandidate, rankCandidates, visibleCandidates, withDepartment, priorities }
