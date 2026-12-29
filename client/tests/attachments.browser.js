import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'

const word = zipSync({
  'word/document.xml': strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Document preview</w:t></w:r></w:p></w:body></w:document>'),
  '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
})

function samplePdf() {
  const drawing = 'BT /F1 24 Tf 48 710 Td (Document preview) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 540 760] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + drawing.length + ' >>\nstream\n' + drawing + '\nendstream',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = pdf.length
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n'
    return offset
  })
  const xref = pdf.length
  pdf += 'xref\n0 6\n0000000000 65535 f \n'
  for (const offset of offsets) pdf += String(offset).padStart(10, '0') + ' 00000 n \n'
  return pdf + 'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n' + xref + '\n%%EOF\n'
}

import { browserHeaders } from './browser-headers.js'

export async function attachments(page, url) {
  const headers = browserHeaders(url)
  const files = Array.from({ length: 30 }, (_, i) => ({
    id: String(i), fileId: 'file_' + i, originalName: 'Report ' + i + '.pdf', extension: 'pdf',
    from: 'sender@example.org', receivedAt: '2026-01-01T18:35:00Z', downloadStatus: 'done',
    extractionStatus: 'extracted', text: 'Document preview', method: 'ocr', ocrConfidence: 49,
    storagePath: 'Storage/test/file.pdf', sha256: 'a'.repeat(64), mailCount: 2,
  }))
  Object.assign(files[26], { originalName: 'Letter.doc', extension: 'doc', ocrConfidence: 50 })
  Object.assign(files[27], { originalName: 'Memo.docx', extension: 'docx', extractionStatus: 'failed', extractionError: 'Reader failed', text: '', method: null })
  Object.assign(files[28], { fileId: null, emailId: 'mail-28', downloadStatus: 'failed', downloadError: 'Interrupted' })
  Object.assign(files[29], { fileId: null, downloadStatus: 'rejected', downloadError: 'Too large' })
  let reads = 0
  let repaired = false
  const retries = []
  let fail = true
  await page.route('**/api/attachments**', async route => {
    const request = route.request()
    const target = new URL(request.url())
    const [, tail] = target.pathname.split('/attachments')
    const id = tail.split('/')[1]
    if (fail) {
      fail = false
      return route.fulfill({ status: 503, headers, json: { error: { message: 'Unavailable' } } })
    }
    if (request.method() === 'POST') {
      retries.push([tail, request.postData()])
      Object.assign(files[id], { downloadStatus: 'done', extractionStatus: 'extracted', text: 'Recovered' })
      return route.fulfill({ status: 202, headers, json: { id } })
    }
    if (id === '25' && reads++ === 0) {
      return route.fulfill({ headers, json: { ...files[25], extractionStatus: 'not_extracted', text: '', method: null } })
    }
    if (id === '28' && repaired && files[28].extractionStatus === 'not_extracted') {
      const pending = { ...files[28] }
      Object.assign(files[28], { extractionStatus: 'extracted', text: 'Text extracted again' })
      return route.fulfill({ headers, json: pending })
    }
    const start = (Number(target.searchParams.get('page')) - 1) * 25
    return route.fulfill({ headers, json: id ? files[id] : { total: files.length, items: files.slice(start, start + 25) } })
  })
  await page.route('**/api/emails/mail-28', route => route.fulfill({ headers, json: { subject: 'Report mail' } }))
  await page.route('**/api/emails/mail-28/attachments/sync', route => {
    assert.equal(route.request().method(), 'POST')
    repaired = true
    Object.assign(files[28], { extractionStatus: 'not_extracted' })
    return route.fulfill({ status: 202, headers, json: { available: ['28'], queued: 1, rejected: 0, failed: 0 } })
  })
  await page.route('**/api/files/*', route => {
    const file = route.request().url()
    if (file.endsWith('_28') && !repaired) return route.fulfill({ headers, status: 404 })
    return route.fulfill({ headers, body: file.endsWith('_27') ? Buffer.from(word) : samplePdf() })
  })
  await page.context().grantPermissions(['clipboard-read','clipboard-write'])
  await page.setViewportSize({ width: 1280, height: 1024 })
  await page.goto(url + 'attachments')
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Retry').click()
  await page.locator('tbody').waitFor()
  assert.equal(await page.locator('tbody tr').count(), 25)
  if (process.env.LIST_SCREENSHOT) await page.screenshot({ path: process.env.LIST_SCREENSHOT })
  await button('Next').click()
  await page.getByText('Report 25.pdf').click()
  await page.getByText('Waiting for extraction...').waitFor()
  const preview = page.locator('iframe[title="PDF preview"]')
  await preview.waitFor()
  const source = await preview.getAttribute('src')
  const options = new URLSearchParams(new URL(source).hash.slice(1))
  assert.equal(options.get('toolbar'), '0')
  assert.equal(options.get('navpanes'), '0')
  await page.getByText(/Low OCR confidence/).waitFor({ timeout: 12000 })
  assert.equal(await preview.getAttribute('src'), source)
  await page.locator('iframe[title="PDF preview"]').waitFor()
  assert.equal(await page.locator('select option').count(), 5)
  if (process.env.VIEWER_SCREENSHOT) await page.screenshot({ path: process.env.VIEWER_SCREENSHOT })
  await button('Copy text').click()
  await button('Copied').waitFor()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Document preview')
  const choose = id => page.locator('select').selectOption(String(id))
  await page.locator('summary').click()
  await page.getByText('a'.repeat(64), { exact: false }).first().waitFor()
  await page.setViewportSize({width: 390, height: 800})
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await choose(26)
  await page.getByText('Preview not available').waitFor()
  assert.equal(await page.getByText(/Low OCR confidence/).count(), 0)
  await page.locator('a[download]').waitFor()
  await page.setViewportSize({width: 1280, height: 900})
  await choose(27)
  await page.frameLocator('iframe[title="DOCX preview"]').getByText('Document preview').waitFor()
  await button('Retry extraction').click()
  await page.locator('pre').getByText('Recovered').waitFor()
  await choose(28)
  await button('Retry download').click()
  await page.locator('pre').getByText('Recovered').waitFor()
  assert.deepEqual(retries, [['/27/retry', null], ['/28/retry', null]])
  await choose(29)
  await page.getByText('Too large').waitFor()
  assert.equal(await page.getByRole('button', { name: /^Retry/ }).count(), 0)
  Object.assign(files[28], { fileId: 'file_28', downloadStatus: 'done', extractionStatus: 'extracted', text: 'Old text' })
  await choose(28)
  await button('Retry preview').waitFor()
  const currentPage = page.url()
  await page.evaluate(() => { window.attachmentSyncMarker = true })
  await button('Sync mail attachments').click()
  await preview.waitFor()
  await page.locator('pre').getByText('Text extracted again').waitFor({ timeout: 12000 })
  assert.equal(page.url(), currentPage)
  assert.ok(await page.evaluate(() => window.attachmentSyncMarker))
  await page.getByText('Back to attachments').click()
  await page.locator('tbody').waitFor()
  assert.equal(await page.locator('tbody tr').count(), 5)
  assert.ok(page.url().endsWith('attachments?page=2'))
  console.log('Attachment checks passed')
}
