export function presetDates(preset, now = new Date()) {
  if (preset === 'All') return { from: null, to: null }
  const local = new Date(now.getTime() + 330 * 60000)
  const to = local.toISOString().slice(0, 10)
  if (preset === 'This week') local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7)
  return { from: local.toISOString().slice(0, 10), to }
}

export function validRange({ from, to }) {
  if (from === null && to === null) return true
  return [from, to].every(value => {
    const time = Date.parse(value + 'T00:00:00Z')
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value
  }) && from <= to
}

export function mailPath({ folder, page, query, dates }) {
  if (!validRange(dates)) return null
  const params = new URLSearchParams({ folder, page })
  if (dates.from) {
    params.set('from', dates.from)
    params.set('to', dates.to)
  }
  if (query.trim()) params.set('q', query.trim())
  return '/emails?' + params
}

export function unreadLabel(value) {
  return value == null ? 'Unknown' : value ? 'Unread kept' : 'Read'
}

export function fileCounts(counts) {
  return ['pdf', 'doc', 'docx'].filter(type => counts?.[type])
    .map(type => counts[type] + ' ' + type.toUpperCase()).join(', ') || '0'
}
