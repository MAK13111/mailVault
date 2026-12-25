import mongoose from 'mongoose'
import { fail, pageOf, recordId } from '../../middlewares/api.js'
import { parseRange } from '../../utils/dates.js'
import { option } from '../../utils/analysis-input.js'

const { Types } = mongoose

const priorities = ['view_first', 'worth_a_look', 'low', 'not_rated']
const workModes = ['onsite', 'hybrid', 'remote', 'not_stated']

function objectId(value) {
  if (!recordId.safeParse(value).success) throw fail('INVALID_INPUT')
  return new Types.ObjectId(value)
}

function receivedRange({ from, to }) {
  const start = from === undefined ? null : parseRange({ from, to: from })
  const end = to === undefined ? null : parseRange({ from: to, to })
  if ((from !== undefined && !start?.dateFrom) || (to !== undefined && !end?.dateTo) ||
    (start && end && start.dateFrom > end.dateTo)) throw fail('INVALID_INPUT', 'Choose a valid received date range')
  return start || end ? { ...(start && { $gte: start.dateFrom }), ...(end && { $lte: end.dateTo }) } : undefined
}

function candidateQuery(query) {
  const page = pageOf(query, ['page', 'department', 'priority', 'workMode', 'sort', 'skill', 'minScore', 'from', 'to'])
  const priority = option(query.priority, priorities)
  const workMode = option(query.workMode, workModes)
  if (query.sort !== undefined && !['rating', 'recent'].includes(query.sort)) throw fail('INVALID_INPUT')
  const receivedAt = receivedRange(query)
  const filter = {}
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
  const order = query.sort === 'recent' ? { receivedAt: -1, _id: -1 } : { 'resumeProfile.overallScore': -1, receivedAt: -1, _id: -1 }
  return { page, order, filter, receivedAt }
}

export { candidateQuery, priorities, objectId }
