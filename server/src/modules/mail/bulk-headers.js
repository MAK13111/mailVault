const headerFields = {
  'list-unsubscribe': 'listUnsubscribe',
  'list-id': 'listId',
  precedence: 'precedence',
  'auto-submitted': 'autoSubmitted',
}

const bulkHeaderNames = Object.keys(headerFields)

function bulkHeaderFields(headers) {
  const bulkHeaders = Object.fromEntries(Object.values(headerFields).map(field => [field, null]))
  const lines = String(headers ?? '').replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)
  for (const line of lines) {
    const colon = line.indexOf(':')
    if (colon < 1) continue
    const name = line.slice(0, colon).toLowerCase()
    if (!Object.hasOwn(headerFields, name)) continue
    const field = headerFields[name]
    const value = line.slice(colon + 1).trim()
    bulkHeaders[field] = bulkHeaders[field] === null ? value : bulkHeaders[field] + '\n' + value
  }
  const precedence = bulkHeaders.precedence?.toLowerCase().split('\n') || []
  const autoSubmitted = bulkHeaders.autoSubmitted?.toLowerCase().split('\n') || []
  return {
    bulkHeaders,
    isBulk: bulkHeaders.listUnsubscribe !== null || bulkHeaders.listId !== null ||
      precedence.some(value => ['bulk', 'list', 'junk'].includes(value)) ||
      autoSubmitted.some(value => value && value.split(';')[0].trim() !== 'no'),
  }
}

module.exports = { bulkHeaderFields, bulkHeaderNames }
