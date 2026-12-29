export function chartStep(days) {
  const peak = Math.max(0, ...days.flatMap(day => [day.mails, day.files]))
  const minimum = Math.max(1, peak / 3)
  const magnitude = 10 ** Math.floor(Math.log10(minimum))
  return [1, 2, 3, 4, 5, 6, 8, 10].find(n => n * magnitude >= minimum) * magnitude
}

export function percentage(count, total) {
  return total ? (100 * count / total).toFixed(1) : '0.0'
}

export function retryRequest(item) {
  const { path, body } = item.retry
  const options = { method: 'POST' }
  if (item.type === 'mail' && path === '/api/sync' && body?.from && body.from === body.to) {
    if (item.retry.mailbox) options.mailbox = item.retry.mailbox
    options.headers = { 'Content-Type': 'application/json' }
    options.body = JSON.stringify({ from: body.from, to: body.to })
  } else if (!['download', 'extraction'].includes(item.type) ||
    path !== '/api/attachments/' + encodeURIComponent(item.attachmentId) + '/retry') {
    throw new Error('Invalid retry action. Refresh the dashboard.')
  }
  return [path.slice('/api'.length), options]
}
