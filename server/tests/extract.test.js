const test = require('node:test')
const assert = require('node:assert/strict')
const { extract, reason, runReader } = require('../src/modules/attachment/extract')
const { ExtractedContent } = require('../src/config/models')

const pdf = { file: 'fixture.pdf', extension: 'pdf', ocrEnabled: true }

test('mixed PDF uses OCR only below 100 characters and keeps page order', async () => {
  const calls = []
  const direct = 'a'.repeat(100)
  const result = await extract(pdf, {
    pdf: async () => ['b'.repeat(99), direct, ''],
    openOcr: async () => ({
      page(n) { calls.push(n); return { text: 'page ' + n, confidence: n === 1 ? 40 : 60 } },
      close() { calls.push('closed') }
    })
  })
  assert.deepEqual(calls, [1, 3, 'closed'])
  assert.equal(result.text, 'page 1\n\n' + direct + '\n\npage 3')
  assert.equal(result.charCount, result.text.length)
  assert.equal(result.method, 'ocr')
  assert.equal(result.ocrConfidence, 50)
  assert.equal(new ExtractedContent(result).toJSON().lowConfidence, false)
  assert.equal(new ExtractedContent({ ...result, ocrConfidence: 49.99 }).toJSON().lowConfidence, true)
})

test('native PDF and Word readers bypass OCR, disabled OCR preserves short text', async () => {
  const tools = { pdf: () => ['x'.repeat(100)], docx: () => ' DOCX ', doc: () => ' DOC ' }
  for (const extension of ['pdf', 'docx', 'doc']) {
    const result = await extract({ ...pdf, extension }, tools)
    assert.equal(result.method, extension + '_text')
    assert.equal(result.text, extension === 'pdf' ? 'x'.repeat(100) : extension.toUpperCase())
  }
  const disabled = { ...pdf, ocrEnabled: false }
  assert.equal((await extract(disabled, { pdf: () => ['short'] })).text, 'short')
  await assert.rejects(extract(disabled, { pdf: () => [''] }), { code: 'OCR_DISABLED' })
})

test('OCR failure closes worker and errors never expose document contents', async () => {
  let closed = false
  await assert.rejects(extract(pdf, { pdf: () => [''], openOcr: () => ({
    page() { throw new Error('failed') }, close() { closed = true }
  }) }))
  assert.ok(closed)
  assert.equal(reason(new Error('password required')), 'Password-protected document')
  assert.doesNotMatch(reason(new Error('private text')), /private/)
  assert.match((await runReader({ file: 'invalid', extension: 'bad' })).error, /unsupported/)
})
