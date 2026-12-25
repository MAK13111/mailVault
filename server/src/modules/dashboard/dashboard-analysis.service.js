const Candidate = require('../candidate/candidate.model')
const { visibleCandidates, withDepartment, priorities } = require('../candidate/candidate.service')
const { categories, mailStats } = require('../category/category.service')
const { aiStatus, scoringRun, statusScope } = require('../resume/resume.service')
const { kolkataDate } = require('../../../utils/dates')
const { RESUME_VERSION } = require('../../../utils/brainer/prompts')

const day = 86400000

function countsFor(keys) {
  return Object.fromEntries(keys.map(key => [key, 0]))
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

module.exports = { analysisStats }
