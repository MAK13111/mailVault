import assert from 'node:assert/strict'
import { browserHeaders } from './browser-headers.js'

export async function checkMails(page, url) {
  const headers = browserHeaders(url)
  const mails = Array.from({ length: 26 }, (_, index) => ({
    id: String(index), folder: index === 1 ? 'Sent' : 'INBOX', subject: 'Message ' + index,
    fromEmail: 'sender@example.org', receivedAt: '2026-12-23T12:00:00Z',
    wasUnread: [true, false, null][index] ?? null, processingStatus: 'done',
    fileCounts: { pdf: 1, doc: 0, docx: 1 },
  }))
  let lastQuery
  let fail = true
  const respond = (route, json, status = 200) => route.fulfill({ headers, json, status })
  await page.route('**/api/emails**', route => {
    const target = new URL(route.request().url())
    const id = target.pathname.split('/emails/')[1]
    if (id) return respond(route, {
      ...mails[id], uidValidity: '950', uid: 21, messageId: '<mail-' + id + '>',
      bodyText: '<strong>Plain text</strong>', inReplyTo: '<parent@test>', references: ['<root@test>', '<parent@test>'], attachments: [
        { id: '77', originalName: 'Statement.pdf', extractionStatus: 'extracted' },
        { id: '78', originalName: 'Letter.docx', extractionStatus: 'failed' },
      ],
    })
    if (fail) {
      fail = false
      return respond(route, { error: { message: 'Mail request failed' } }, 503)
    }
    lastQuery = Object.fromEntries(target.searchParams)
    const sent = lastQuery.folder === 'sent'
    const found = lastQuery.q === 'nothing' ? [] : lastQuery.q || sent ? [mails[1]] : mails
    const start = (Number(lastQuery.page) - 1) * 25
    return respond(route, {
      items: found.slice(start, start + 25), total: found.length,
      folderCounts: lastQuery.q ? { all: found.length, inbox: 0, sent: found.length } : { all: 26, inbox: 25, sent: 1 },
    })
  })
  const idle = { status: 'idle', total: 0, processed: 0, failed: 0 }
  let run = idle
  let paused = ['run_one', 'run_two'].map(runId => ({
    runId, status: 'paused', from: '2026-12-01', to: '2026-12-02', total: 8, processed: 2, failed: 1,
  }))
  const posts = []
  await page.route('**/api/sync**', route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    if (path.endsWith('/current')) return respond(route, run)
    if (path.endsWith('/paused')) return respond(route, { items: paused })
    posts.push([path, req.postData()])
    const resume = path.endsWith('/resume')
    run = { runId: resume ? 'run_two' : 'run_new', status: 'running', discovering: true, total: 0, processed: 0, failed: 0 }
    if (resume) paused = paused.filter(item => item.runId !== run.runId)
    if (posts.length === 3) return respond(route, { error: { code: 'SYNC_RUNNING' } }, 409)
    return respond(route, run, 202)
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const text = name => page.getByText(name, { exact: true })
  const resumes = button('Resume sync')
  await page.goto(url + 'mails')
  await button('Retry').click()
  await text('950:21').waitFor()
  assert.equal(await page.locator('tbody tr').count(), 25)
  assert.equal(await resumes.count(), 2)
  await text('run_one').waitFor()
  await text('run_two').waitFor()
  if (process.env.MAIL_SCREENSHOT) await page.screenshot({ path: process.env.MAIL_SCREENSHOT })
  await text('<strong>Plain text</strong>').waitFor()
  await text('<root@test> <parent@test>').waitFor()
  assert.equal(await page.locator('aside strong').count(), 0)
  assert.equal(await page.getByRole('link', { name: /Statement.pdf/ }).getAttribute('href'), '/attachments/77')
  for (const state of ['Unread kept', 'Read', 'Unknown', '1 PDF, 1 DOCX']) await text(state).first().waitFor()
  await button('Message 1').click()
  await text('<mail-1>').waitFor()
  await button('Next').click()
  await text('<mail-25>').waitFor()
  await button('Sent (1)').click()
  await text('<mail-1>').waitFor()
  assert.equal(lastQuery.page, '1')
  const input = page.getByRole('searchbox')
  await input.fill('nothing')
  await text('No saved mail matches these filters.').waitFor()
  await input.fill('a+[?]&')
  await button('All (1)').waitFor()
  assert.equal(lastQuery.q, 'a+[?]&')
  await button('Custom range').click()
  const start = button('Start sync')
  assert.ok(await start.isDisabled())
  await page.getByLabel('From', { exact: true }).fill('2026-12-23')
  await page.getByLabel('To', { exact: true }).fill('2026-12-22')
  assert.ok(await start.isDisabled())
  await page.getByLabel('To', { exact: true }).fill('2026-12-23')
  await text('<mail-1>').waitFor()
  await start.click()
  const progress = page.getByRole('progressbar', { name: 'Sync progress', exact: true })
  await text('Finding new mails…').waitFor()
  assert.equal(await progress.getAttribute('value'), null)
  run = { ...run, discovering: false, total: 112, processed: 104, newTotal: 12, newProcessed: 4, failed: 1 }
  await text('4 of 12 new mails processed \u00b7 1 failed').waitFor()
  assert.equal(await progress.getAttribute('value'), '4')
  assert.equal(await progress.getAttribute('max'), '12')
  assert.equal(lastQuery.folder, 'sent')
  assert.deepEqual(JSON.parse(posts[0][1]), { from: lastQuery.from, to: lastQuery.to })
  assert.equal(lastQuery.from, '2026-12-23')
  assert.ok(await button('Syncing...').isDisabled())
  assert.ok(await resumes.first().isDisabled())
  run = { ...run, status: 'completed', newProcessed: 12, failed: 0 }
  await text('completed').waitFor()
  await resumes.last().click()
  await button('Syncing...').waitFor()
  assert.deepEqual(posts[1], ['/api/sync/run_two/resume', null])
  assert.equal(await resumes.count(), 1)
  run = { ...run, status: 'completed', discovering: false }
  await text('completed').waitFor()
  await button('All').click()
  await start.click()
  await button('Syncing...').waitFor()
  assert.deepEqual(JSON.parse(posts[2][1]), { from: null, to: null })
  assert.equal(lastQuery.from, undefined)
  assert.equal(await resumes.count(), 1)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await page.route('**/api/status', route => respond(route, { error: { code: 'OFFLINE' } }, 503))
  run = idle
  await page.reload()
  await text('Offline. Reconnect to sync. Saved mail remains available.').waitFor()
  await text('950:21').waitFor()
  assert.ok(await start.isDisabled())
  assert.ok(await resumes.first().isDisabled())
  await button('Switch to dark mode').click()
  assert.ok(await page.locator('html.dark').count())
  assert.equal(posts.length, 3)
  console.log('Mail and sync checks passed')
}
