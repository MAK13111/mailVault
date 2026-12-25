const sections = ['skills', 'strengths', 'experience', 'projects', 'industryRelevance']

function text(value, limit = 300) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= limit
}

function score(value) {
  return Number.isInteger(value) && value >= 1 && value <= 100
}

function parseResume(raw, input) {
  const value = JSON.parse(raw)
  if (!Array.isArray(value?.candidates) || !value.candidates.length || value.candidates.length > 20) return null
  for (const person of value.candidates) {
    if (!person || !score(person.overallScore) || !(person.name === null || text(person.name)) ||
      !(person.experienceYears === null || (Number.isFinite(person.experienceYears) && person.experienceYears >= 0)) ||
      !(person.departmentId === null || input.departments.some(department => department.id === person.departmentId)) ||
      !['onsite', 'hybrid', 'remote', 'not_stated'].includes(person.workMode) ||
      !['yes', 'no', 'not_stated'].includes(person.fieldWork) || !(person.workLocation === null || text(person.workLocation))) return null
    for (const key of sections) {
      const section = person.sections?.[key]
      if (!section || !score(section.score) || !text(section.reason) || !Array.isArray(section.items) ||
        section.items.length > 20 || !section.items.every(item => text(item))) return null
    }
  }
  return { candidates: value.candidates.map(person => ({
    overallScore: person.overallScore, name: person.name, experienceYears: person.experienceYears, departmentId: person.departmentId,
    workMode: person.workMode, fieldWork: person.fieldWork, workLocation: person.workLocation,
    sections: Object.fromEntries(sections.map(key => {
      const { items, score, reason } = person.sections[key]
      return [key, { items, score, reason }]
    })),
  })) }
}

function parseRanking(raw, input) {
  const value = JSON.parse(raw)
  if (!Array.isArray(value?.ranking) || value.ranking.length > input.candidates.length) return null
  const valid = new Set(input.candidates.map(row => row.id))
  for (const row of value.ranking) {
    if (!row || !valid.delete(row.id) || !score(row.score) || !text(row.reason)) return null
  }
  return { ranking: value.ranking.map(({ id, score, reason }) => ({ id, score, reason })) }
}

module.exports = { parseResume, parseRanking, sections }
