import assert from 'node:assert/strict'

import { browserHeaders } from './browser-headers.js'
const body = { from: '2026-12-23', to: '2026-12-23' }
const rows = [
  { type: 'mail', emailId: '1', attachmentId: '11', subject: 'Merged failure', originalName: 'Invoice.pdf',
    reason: 'Download interrupted', retry: { path: '/api/sync', body } },
  { type: 'mail', emailId: '2', subject: 'Contract update', reason: 'Mail processing failed', retry: { path: '/api/sync', body } },
  { type: 'download', emailId: '3', attachmentId: '33', originalName: 'Report.doc',
    reason: 'Connection interrupted', retry: { path: '/api/attachments/33/retry', body: null } },
  { type: 'extraction', emailId: '4', attachmentId: '44', originalName: 'Scan.pdf',
    storagePath: 'Storage/file_4/file.pdf', reason: 'OCR timed out', retry: { path: '/api/attachments/44/retry', body: null } },
]

export async function checkDashboard(page, url) {
  const headers = browserHeaders(url)
  const respond = (route, json, status = 200) => route.fulfill({ headers, json, status })
  await page.setViewportSize({ width: 1280, height: 1024 })
  let fail = true
  let empty = false
  let items = [...rows]
  let current = 0
  let retryError = true
  let statusUnavailable = true
  const posts = []
  const gatewayError = (route, status) => route.fulfill({
    status, headers, contentType: 'text/html', body: '<h1>Memory limit exceeded</h1>',
  })
  await page.route('**/api/status', route => {
    if (!statusUnavailable) return respond(route, { connectionStatus: 'connected' })
    statusUnavailable = false
    return gatewayError(route, 502)
  })
  await page.route('**/api/stats', route => {
    if (fail) {
      fail = false
      return gatewayError(route, 507)
    }
    const perDay = [76,93,0,46,102,84,97].map((n,i) => ({
      date: '2026-12-' + (17 + i), mails: empty ? 0 : n, files: empty ? 0 : Math.floor(n / 2),
    }))
    return respond(route, {
      accountEmail: 'archive@example.org', savedMails: empty ? 0 : 1482,
      folderCounts: { inbox: empty ? 0 : 1104, sent: empty ? 0 : 378 },
      uniqueFiles: empty ? 0 : 614, records: empty ? 0 : 689, duplicates: empty ? 0 : 75,
      extracted: empty ? 0 : 598, extraction: empty ? { direct: 0, ocr: 0, queued: 0, failed: 0 }
        : { direct: 432, ocr: 166, queued: 15, failed: 1 },
      perDay, failedItems: items.length, needsAttention: items,
    })
  })
  await page.route('**/api/sync/current', route => {
    if (++current === 1) return respond(route, { status: 'running' })
    items = items.filter(item => item.type !== 'mail')
    return respond(route, { status: 'completed', processed: 2, failed: 0 })
  })
  async function retry(route) {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const path = new URL(req.url()).pathname
    posts.push([req.method(), path, req.postData()])
    if (retryError) {
      retryError = false
      return respond(route, { error: { message: 'Retry failed' } }, 503)
    }
    if (path !== '/api/sync') items = items.filter(item => item.retry.path !== path)
    return respond(route, {}, 202)
  }
  await page.route('**/api/sync', retry)
  await page.route('**/api/attachments/*/retry', retry)
  const text = name => page.getByText(name, { exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  await page.goto(url)
  await text('Server temporarily unavailable. Retrying automatically.').waitFor()
  await text('Online').waitFor()
  await button('Switch to light mode').click()
  await text('archive@example.org').waitFor()
  for (const value of ['1,482', '614', '598', '4', '432 \u00b7 70.4%', 'Contract update']) await text(value).waitFor()
  assert.equal(await page.locator('tbody tr').count(), 4)
  assert.equal(await text('Invoice.pdf').count(), 1)
  assert.equal(await page.locator('.chart-day').count(), 7)
  await page.getByRole('img', { name: '2026-12-19: 0 mails, 0 files' }).focus()
  await text('2026-12-19: 0 mails, 0 files').waitFor()
  await page.locator('h1').click()
  if (process.env.DASH_SCREENSHOT) await page.screenshot({ path: process.env.DASH_SCREENSHOT })
  await button('Retry extraction').click()
  await text('Retry failed').waitFor()
  await button('Retry extraction').click()
  await text('Scan.pdf').waitFor({ state: 'detached' })
  await button('Retry download').click()
  await text('Report.doc').waitFor({ state: 'detached' })
  await button('Retry mail').first().click()
  await text('View progress').waitFor()
  assert.ok(await button('Retry mail').first().isDisabled())
  await text('No mail or files need attention.').waitFor()
  assert.deepEqual(posts, [
    ['POST','/api/attachments/44/retry',null], ['POST','/api/attachments/44/retry',null],
    ['POST','/api/attachments/33/retry',null], ['POST','/api/sync',JSON.stringify(body)],
  ])
  await page.getByRole('link', { name: 'Open attachments' }).click()
  assert.equal(new URL(page.url()).pathname, '/attachments')
  empty = true
  await page.goto(url)
  await text('Choose dates and start a sync').waitFor()
  assert.equal(await text('0 \u00b7 0.0%').count(), 4)
  await page.setViewportSize({ width: 390, height: 800 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await page.getByRole('link', { name: 'Open all mails' }).click()
  assert.equal(new URL(page.url()).pathname, '/mails')
  console.log('Dashboard checks passed')
}
