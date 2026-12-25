import { checkStates } from './states.browser.js'
import { checkPhase2 } from './phase2.browser.js'
import { checkDashboard } from './dashboard.browser.js'
import { checkMails } from './mails.browser.js'
import { attachments } from './attachments.browser.js'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium } from 'playwright'

const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined),
})
let server
try {
  server = await preview({ preview: { host: '127.0.0.1', port: 4179, strictPort: false } })
  const url = server.resolvedUrls.local[0]
  const page = await browser.newPage({ colorScheme: 'light' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  let requests = 0
  let code
  await page.route('**/status', route => {
    requests++
    return route.fulfill({
      status: code ? 503 : 200,
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: code ? { error: { code } } : { connectionStatus: 'connected' },
    })
  })
  async function checkPage(title, tab) {
    await page.getByRole('heading', { name: title, exact: true }).waitFor()
    assert.equal(await page.locator('nav [aria-current="page"]').innerText(), tab)
  }
  await page.route('**/api/attachments**', route => route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, status: 404, json: { error: { message: 'Not found' } } }))
  await page.route('**/api/stats', route => route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' }, json: {error: {message: 'Unavailable'}} }))
  await page.goto(url)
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
  assert.deepEqual(errors, [])
  console.log('Frame checks passed')
} finally {
  await browser.close()
  await server?.close()
}
