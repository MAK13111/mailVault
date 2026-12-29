import { checkStates } from './states.browser.js'
import { checkPhase2 } from './phase2.browser.js'
import { checkDashboard } from './dashboard.browser.js'
import { checkMails } from './mails.browser.js'
import { attachments } from './attachments.browser.js'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium } from 'playwright'
import { browserHeaders } from './browser-headers.js'

const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined),
})
let server
try {
  server = await preview({ preview: { host: '127.0.0.1', port: 4179, strictPort: false } })
  const url = server.resolvedUrls.local[0]
  const headers = browserHeaders(url)
  const page = await browser.newPage({ colorScheme: 'light' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  let requests = 0
  let code
  const primary = { id: 'primary', email: 'archive@example.org' }
  const secondary = { id: 'secondary', email: 'second@example.org' }
  let showSecondMailbox = false
  await page.route('**/api/mailboxes', route => route.fulfill({
    headers, json: { items: showSecondMailbox ? [primary, secondary, { id: 'both', email: 'Both' }] : [primary] },
  }))
  await page.route('**/status', route => {
    requests++
    return route.fulfill({
      status: code ? 503 : 200,
      headers,
      json: code ? { error: { code } } : { connectionStatus: 'connected' },
    })
  })
  async function checkPage(title, tab) {
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    assert.equal(await page.locator('nav [aria-current="page"]').innerText(), tab)
  }
  await page.route('**/api/attachments**', route => route.fulfill({ headers, status: 404, json: { error: { message: 'Not found' } } }))
  await page.route('**/api/stats', route => route.fulfill({ status: 503, headers, json: {error: {message: 'Unavailable'}} }))
  const email = 'owner@example.test'
  const password = 'Synthetic fixture passphrase'
  let accountExists = false
  let signedIn = false
  await page.route('**/api/auth/**', route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const path = new URL(request.url()).pathname
    if (path.endsWith('/logout')) signedIn = false
    if (path.endsWith('/register') || path.endsWith('/login')) {
      if (request.postDataJSON()?.password !== password) {
        return route.fulfill({ headers, status: 401, json: { error: { message: 'Invalid email or password' } } })
      }
      accountExists = signedIn = true
    }
    return route.fulfill({ headers, json: { accountExists, user: signedIn ? { email } : null } })
  })
  await page.goto(url)
  await page.getByRole('heading', { name: 'Create account' }).waitFor()
  assert.equal(await page.getByRole('navigation', { name: 'Primary' }).count(), 0)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await checkPage('Mailbox & AI analysis dashboard', 'Dashboard')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('heading', { name: 'Sign in' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Create account' }).count(), 0)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('Incorrect password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('alert').filter({ hasText: 'Invalid email or password' }).waitFor()
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await checkPage('Mailbox & AI analysis dashboard', 'Dashboard')
  await page.getByText('Online', { exact: true }).waitFor()
  await page.getByText('Read-only', { exact: true }).waitFor()
  const initial = requests
  const mails = page.getByRole('link', { name: 'All mails', exact: true })
  await mails.focus()
  await page.keyboard.press('Enter')
  await checkPage('All saved mails & read activity', 'All mails')
  await page.locator('nav a[href="/attachments"]').click()
  await checkPage('Attachments & OCR', 'Attachments & OCR')
  await page.locator('nav a[href="/categories"]').click()
  await checkPage('AI mail categories', 'Categories')
  await page.locator('nav a[href="/resumes"]').click()
  await checkPage('Resumes & candidate ranking', 'Resumes')
  await page.locator('nav a[href="/departments"]').click()
  await checkPage('Departments & skill rules', 'Departments')
  assert.equal(requests, initial)
  await page.getByRole('button', { name: 'Switch to dark mode' }).click()
  await page.goto(url + 'attachments/123')
  await checkPage('Attachments & side-by-side viewer', 'Attachments & OCR')
  assert.ok(await page.locator('html.dark').count())
  await page.getByRole('button', { name: 'Switch to light mode' }).click()
  await page.getByText('Back to attachments').click()
  await checkPage('Attachments & OCR', 'Attachments & OCR')
  code = 'WRONG_CREDENTIALS'
  await page.reload()
  await page.getByRole('button', { name: 'Wrong credentials. Retry connection check' }).waitFor()
  assert.equal(await page.locator('html.dark').count(), 0)
  for (const width of [1280, 960, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 720 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Overflow at ' + width)
  }
  code = 'OFFLINE'
  await page.getByRole('button', { name: 'Wrong credentials. Retry connection check' }).click()
  await page.getByRole('button', { name: 'Offline. Retry connection check' }).waitFor()
  code = null
  await page.getByRole('button', { name: 'Offline. Retry connection check' }).click()
  await page.getByText('Online').waitFor()
  await attachments(page, url)
  await checkMails(page, url)
  await checkDashboard(page, url)
  await checkPhase2(page, url)
  await checkStates(page, url)
  const secondMail = {
    id: 'second-mail', source_mail: secondary.email, folder: 'INBOX', uid: 1, uidValidity: '1',
    subject: 'Message from the second mailbox', receivedAt: '2026-12-20T10:00:00Z',
    processingStatus: 'done', bodyText: 'Second mailbox message body', attachments: [], fileCounts: {},
  }
  let secondSync = false
  await page.route('**/api/mailboxes/secondary/**', route => {
    const req = route.request()
    const path = new URL(req.url()).pathname.replace('/api/mailboxes/secondary', '')
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    if (path === '/sync') {
      secondSync = true
      return route.fulfill({ headers, status: 202, json: { runId: 'secondary-run', status: 'running' } })
    }
    const responses = {
      '/status': { connectionStatus: 'connected' },
      '/emails': { total: 1, items: [secondMail], folderCounts: { all: 1, inbox: 1, sent: 0 } },
      '/emails/second-mail': secondMail,
      '/sync/paused': { items: [] },
      '/sync/current': secondSync
        ? { runId: 'secondary-run', status: 'completed', total: 1, processed: 1, failed: 0, newTotal: 1, newProcessed: 1 }
        : { runId: null, status: 'idle', total: 0, processed: 0, failed: 0 },
    }
    if (responses[path]) return route.fulfill({ headers, json: responses[path] })
    return route.fulfill({ headers, status: 404, json: { error: { message: 'Unavailable' } } })
  })
  showSecondMailbox = true
  await page.goto(url)
  await page.getByRole('combobox', { name: 'Mailbox' }).selectOption('secondary')
  await page.getByRole('link', { name: 'All mails', exact: true }).click()
  await page.getByText('Second mailbox message body', { exact: true }).waitFor()
  await page.getByText('Source mailbox: second@example.org', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Start sync', exact: true }).click()
  await page.getByText(/1 of 1 new mails processed/).waitFor()
  assert.ok(secondSync)
  await page.reload()
  await page.getByText('Second mailbox message body', { exact: true }).waitFor()
  assert.equal(await page.getByRole('combobox', { name: 'Mailbox' }).inputValue(), 'secondary')
  const firstMail = { ...secondMail, id: 'first-mail', subject: 'Message from the primary mailbox',
    source_mail: primary.email, bodyText: 'Primary mailbox message body' }
  const resumeActions = []
  const reanalysisJobs = [primary, secondary].map(({ id, email }, index) => ({
    email, job: { id, total: index + 2, done: 1, failed: 0 },
  }))
  await page.route('**/api/mailboxes/both/**', route => {
    const req = route.request()
    const path = new URL(req.url()).pathname.replace('/api/mailboxes/both', '')
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    if (req.method() === 'POST') {
      resumeActions.push(path)
      return route.fulfill({ headers, status: 202, json: {
        jobs: reanalysisJobs,
        ...(path.endsWith('/score-resumes') && { warning: 'Second mailbox could not start scoring.' }),
      } })
    }
    const combined = {
      '/status': { connectionStatus: 'connected' },
      '/emails': { total: 2, items: [firstMail, secondMail], folderCounts: { all: 2, inbox: 2, sent: 0 } },
      '/emails/first-mail': firstMail,
      '/emails/second-mail': secondMail,
      '/sync/current': { runId: null, status: 'idle', total: 0, processed: 0, failed: 0 },
      '/sync/paused': { items: [] },
      '/stats': { analysis: { ai: { enabled: true, usedToday: 0, dailyLimit: 10 } } },
      '/candidates': { items: [], total: 0 },
      '/ai/score-resumes': { active: false, total: 5, scored: 2, pending: 3, failed: 0,
        from: '2026-11-01T00:00:00+05:30', until: '2027-01-01T00:00:00+05:30' },
      '/ai/reanalyze-resumes': { jobs: resumeActions.includes('/ai/reanalyze-resumes') ? reanalysisJobs : [] },
    }
    return route.fulfill({ headers, json: combined[path] })
  })
  await page.getByRole('combobox', { name: 'Mailbox' }).selectOption({ label: 'Both' })
  await page.getByRole('button', { name: firstMail.subject }).waitFor()
  await page.getByRole('button', { name: secondMail.subject }).click()
  await page.getByText(secondMail.bodyText, { exact: true }).waitFor()
  await page.getByRole('button', { name: firstMail.subject }).click()
  await page.getByText(firstMail.bodyText, { exact: true }).waitFor()
  await page.locator('nav a[href="/resumes"]').click()
  await page.getByRole('progressbar', { name: 'Resume scoring progress' }).waitFor()
  await page.getByRole('button', { name: 'Score resumes from the past 2 months' }).click()
  await page.getByRole('alert').filter({ hasText: 'Second mailbox could not start scoring.' }).waitFor()
  await page.getByRole('button', { name: 'Reanalyze All the Resumes' }).click()
  for (const { email, job } of reanalysisJobs) {
    const progress = page.getByRole('progressbar', { name: 'Resume reanalysis progress for ' + email })
    await progress.waitFor()
    assert.equal(await progress.getAttribute('max'), String(job.total))
    assert.equal(await progress.getAttribute('value'), String(job.done))
  }
  assert.deepEqual(resumeActions, ['/ai/score-resumes', '/ai/reanalyze-resumes'])
  assert.deepEqual(errors, [])
  console.log('Frame checks passed')
} finally {
  await browser.close()
  await server?.close()
}
