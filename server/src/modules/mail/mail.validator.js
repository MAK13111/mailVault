import { fail, pageOf } from '../../middlewares/api.js'
import { parseRange } from '../../utils/dates.js'

function mailFilter(query) {
  const filter = {}
  if (query.from !== undefined || query.to !== undefined) {
    const range = parseRange({ from: query.from, to: query.to })
    if (!range) throw fail('INVALID_INPUT', 'Provide valid from and to dates')
    filter.receivedAt = { $gte: range.dateFrom, $lte: range.dateTo }
  }
  if (query.q !== undefined) {
    if (typeof query.q !== 'string') throw fail('INVALID_INPUT')
    const term = query.q.trim()
    if (term) {
      const escaped = term.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')
      const match = new RegExp(escaped, 'i')
      filter.$or = ['subject', 'fromName', 'fromEmail', 'messageId'].map(field => ({ [field]: match }))
    }
  }
  return filter
}

export function mailQuery(query) {
  const page = pageOf(query, ['page', 'from', 'to', 'folder', 'q'])
  const folder = query.folder ?? 'all'
  if (typeof folder !== 'string' || !/^(all|inbox|sent)$/i.test(folder)) throw fail('INVALID_INPUT', 'Invalid folder')
  const filter = mailFilter(query)
  return { page, selected: folder.toLowerCase(), filter }
}
