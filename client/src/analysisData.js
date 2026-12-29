export const CATEGORIES = [
  { key: 'resume', label: 'Resume' },
  { key: 'others', label: 'Others' },
]

export const PRIORITIES = [
  { key: 'all', label: 'All' },
  { key: 'view_first', label: 'View first (70+)' },
  { key: 'worth_a_look', label: 'Worth a look (50-69)' },
  { key: 'low', label: 'Low (1-49)' },
  { key: 'not_rated', label: 'not_rated' },
]

export const WORK_MODES = ['onsite', 'hybrid', 'remote', 'not_stated']

export function categoryPath({ category = 'all', needsReview = false, query = '', page = 1 }) {
  const params = new URLSearchParams({ page: String(page) })
  if (category && category !== 'all') params.set('category', category)
  if (needsReview) params.set('needsReview', 'true')
  if (query.trim()) params.set('q', query.trim())
  return '/categorized?' + params
}

export function candidatesPath({ department = 'all', priority = 'all', workMode = 'all', sort = 'rating', page = 1, skill = '', minScore = '', from = '', to = '' }) {
  const params = new URLSearchParams({ page: String(page), sort })
  if (department && department !== 'all') params.set('department', department)
  if (priority && priority !== 'all') params.set('priority', priority)
  if (workMode && workMode !== 'all') params.set('workMode', workMode)
  if (skill.trim()) params.set('skill', skill.trim())
  if (minScore !== '') params.set('minScore', String(minScore))
  if (from) params.set('from', from)
  if (to) params.set('to', to)
  return '/candidates?' + params
}

export function categoryTone(category) {
  switch (category) {
    case 'resume': return 'cat-resume'
    default: return 'checking'
  }
}

export function priorityTone(priority) {
  switch (priority) {
    case 'view_first': return 'online'
    case 'worth_a_look': return 'offline'
    case 'low': return 'error'
    default: return 'checking'
  }
}

export function priorityTextClass(priority) {
  switch (priority) {
    case 'view_first': return 'text-(--success)'
    case 'worth_a_look': return 'text-(--warning)'
    case 'low': return 'text-(--error)'
    default: return 'muted'
  }
}

export function confidenceTier(value) {
  if (!Number.isFinite(value)) return { pill: 'checking', text: 'muted' }
  if (value >= 0.7) return { pill: 'online', text: 'text-(--success)' }
  if (value >= 0.5) return { pill: 'offline', text: 'text-(--warning)' }
  return { pill: 'error', text: 'text-(--error)' }
}

export function breakdownTextClass(value, max) {
  if (!Number.isFinite(value) || !max) return 'muted'
  const ratio = value / max
  if (ratio >= 0.7) return 'text-(--success)'
  if (ratio >= 0.5) return 'text-(--warning)'
  return 'text-(--error)'
}

export function usageBarColor(percent, isError = false) {
  if (isError || percent >= 90) return 'var(--error)'
  if (percent >= 70) return 'var(--warning)'
  return 'var(--success)'
}

export function formatConfidence(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '\u2014'
}

export function formatResumeScore(value) {
  return Number.isInteger(value) && value >= 1 && value <= 100 ? value + ' / 100' : null
}

export function splitSkills(skills, max = 5) {
  const list = Array.isArray(skills) ? skills.filter(Boolean) : []
  return { visible: list.slice(0, max), overflow: Math.max(0, list.length - max) }
}

export function parseSkillsInput(text) {
  if (typeof text !== 'string') return []
  const seen = new Map()
  for (const part of text.split(',')) {
    const skill = part.trim()
    if (skill && !seen.has(skill.toLowerCase())) seen.set(skill.toLowerCase(), skill)
  }
  return [...seen.values()]
}

export function addSkill(skills, raw) {
  const existing = new Set(skills.map(skill => skill.toLowerCase()))
  const additions = parseSkillsInput(raw).filter(skill => !existing.has(skill.toLowerCase()))
  return additions.length ? [...skills, ...additions] : skills
}

export function aiStatusInfo(ai) {
  if (!ai) return { label: 'Unavailable', tone: 'checking', active: false, detail: '' }
  if (!ai.enabled || ai.pauseReason === 'AI_DISABLED') {
    return { label: 'Brainer off', tone: 'checking', active: false, detail: 'AI_ENABLED is false on the server.' }
  }
  switch (ai.pauseReason) {
    case null:
    case undefined:
      return { label: 'Brainer active', tone: 'online', active: true, detail: '' }
    case 'TRIAL_REQUIRED':
      return { label: 'Approval required', tone: 'offline', active: false, detail: 'The resume queue is awaiting approval.' }
    case 'BACKLOG_APPROVAL_REQUIRED':
      return { label: 'Approval required', tone: 'offline', active: false, detail: 'The previous-month resume queue is awaiting approval.' }
    case 'DAILY_LIMIT':
      return { label: 'Daily limit reached', tone: 'offline', active: false, detail: 'Resumes automatically at UTC midnight.' }
    case 'INVALID_API_KEY':
      return { label: 'Invalid API key', tone: 'error', active: false, detail: 'Check OPENROUTER_API_KEY on the server.' }
    case 'NO_FREE_MODEL':
      return { label: 'No free model', tone: 'error', active: false, detail: 'No eligible OpenRouter free model available right now.' }
    case 'RATE_LIMITED':
      return { label: 'Rate limited', tone: 'offline', active: false, detail: 'Waiting for model cooldown to expire.' }
    default:
      return { label: 'Paused: ' + ai.pauseReason, tone: 'offline', active: false, detail: '' }
  }
}

const scoringDate = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeZone: 'Asia/Kolkata',
})

export function scoreRunDates(run) {
  return scoringDate.format(new Date(run.from)) + ' to ' + scoringDate.format(new Date(Date.parse(run.until) - 1))
}

export function categoryTrendValues(day) {
  return {
    resume: day?.resume || 0,
    others: day?.others || 0,
  }
}

export function categoryTrendStep(days) {
  const peak = Math.max(0, ...days.flatMap(day => {
    const { resume, others } = categoryTrendValues(day)
    return [resume, others]
  }))
  const minimum = Math.max(1, peak / 3)
  const magnitude = 10 ** Math.floor(Math.log10(minimum))
  return [1, 2, 3, 4, 5, 6, 8, 10].find(n => n * magnitude >= minimum) * magnitude
}

export function departmentCountsMap(byDepartment) {
  const map = new Map()
  for (const row of byDepartment || []) {
    map.set(row.departmentId ?? 'unassigned', row.count || 0)
  }
  return map
}
