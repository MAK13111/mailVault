const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { runReader } = require('../src/modules/attachment/extract')

async function read(name, extension, ocrEnabled) {
  const file = path.join(__dirname, 'fixtures', name)
  const response = await runReader({ file, extension, ocrEnabled })
  assert.ifError(response.error ? new Error(response.error) : null)
  return response.result
}

test('real DOCX parser extracts the sample resume', async () => {
  const result = await read('sample.docx', 'docx', false)
  assert.equal(result.method, 'docx_text')
  assert.equal(result.text, 'Sample resume')
})

test('real PDF parser and local OCR preserve native and scanned pages', async () => {
  const direct = await read('mixed.pdf', 'pdf', false)
  assert.equal(direct.method, 'pdf_text')
  assert.match(direct.text, /Application received/)
  assert.doesNotMatch(direct.text, /MAIL READER TEST/)
  const result = await read('mixed.pdf', 'pdf', true)
  assert.equal(result.method, 'ocr')
  assert.match(result.text, /Application received[\s\S]*MAIL READER TEST/i)
  assert.ok(result.ocrConfidence >= 0 && result.ocrConfidence <= 100)
})
