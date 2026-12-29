import assert from 'node:assert/strict'

import { browserHeaders } from './browser-headers.js'

export async function checkStates(page, url) {
  const headers = browserHeaders(url)
  let code = 'OFFLINE'
  await page.route('**/api/status', route => route.fulfill({
    status: 503, headers, json: { error: { code } },
  }))
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.route('**/api/attachments?page=1', async route => {
    await pending
    await route.fulfill({ headers, json: { items: [], total: 0 } })
  })
  await page.goto(url + 'attachments')
  await page.getByText('Loading attachments', { exact: true }).waitFor()
  await page.getByText('Offline. Reconnect to sync. Saved mail remains available.').waitFor()
  release()
  await page.getByText('No attachments saved yet.').waitFor()
  assert.equal(await page.getByRole('main').getByRole('link', { name: 'Open all mails' }).getAttribute('href'), '/mails')
  code = 'WRONG_CREDENTIALS'
  await page.getByRole('button', { name: 'Offline. Retry connection check' }).click()
  await page.getByText('Wrong credentials. Check the server account settings before retrying.').waitFor()
  await page.setViewportSize({ width: 320, height: 800 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await page.reload()
  await page.getByRole('link', { name: 'Skip to content' }).waitFor({ state: 'attached' })
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main')
  for (const dark of [false, true]) {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    if (Boolean(await page.locator('html.dark').count()) !== dark) {
      await page.getByRole('button', { name: dark ? 'Switch to dark mode' : 'Switch to light mode' }).click()
    }
    assert.equal(await page.locator('html.dark').count(), Number(dark))
    const panel = page.getByRole('main').locator('.panel').first()
    await panel.waitFor()
    const appearance = await panel.evaluate(element => ({
      background: window.getComputedStyle(document.body).backgroundColor,
      card: window.getComputedStyle(element).backgroundColor,
      shadow: window.getComputedStyle(element).boxShadow,
    }))
    assert.notEqual(appearance.card, appearance.background)
    assert.equal(appearance.shadow === 'none', dark, 'card shadow should be visible in light mode')
    assert.equal(appearance.background, dark ? 'rgb(18, 19, 22)' : 'rgb(240, 244, 250)')
    const ratios = await page.evaluate(() => {
      const style = window.getComputedStyle(document.documentElement)
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d', { willReadFrequently: true })
      function luminance(token) {
        context.fillStyle = style.getPropertyValue('--' + token).trim()
        context.fillRect(0, 0, 1, 1)
        const channels = Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3)
        const linear = channels.map(channel => {
          const n = channel / 255
          return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4
        })
        return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2]
      }
      return [
        ['on-background', 'background'], ['on-surface-variant', 'surface-container-low'],
        ['on-surface', 'surface-container-lowest'],
        ['on-primary', 'primary'], ['on-primary-container', 'primary-container'],
        ['on-secondary-container', 'secondary-container'], ['on-error-container', 'error-container'],
        ['on-warning-container', 'warning-container'], ['on-success-container', 'success-container'],
      ].map(pair => {
        const [low, high] = pair.map(luminance).sort((a,b) => a-b)
        return [pair.join(' / '), (high + .05) / (low + .05)]
      })
    })
    for (const [pair, ratio] of ratios) assert.ok(ratio >= 4.5, pair + ' contrast ' + ratio)
  }
  const filename = 'x'.repeat(250) + '.pdf'
  await page.route('**/api/attachments/long', route => route.fulfill({
    headers, json: {
      id: 'long', originalName: filename, downloadStatus: 'done', extractionStatus: 'extracted',
      text: 'y'.repeat(2000), sha256: 'a'.repeat(64), storagePath: 'Storage/' + 'a'.repeat(64) + '/file.pdf', mailCount: 1,
    },
  }))
  await page.goto(url + 'attachments/long')
  await page.getByRole('heading', { name: filename }).waitFor()
  await page.locator('summary').click()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  console.log('UI state, keyboard and contrast checks passed')
}
