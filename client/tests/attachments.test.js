import assert from 'node:assert/strict'
import test from 'node:test'
import { status, lowConfidence } from '../src/attachmentApi.js'

test('only numeric OCR confidence below 50 triggers a warning', () => {
  for (const confidence of [0, 49.99, 50, 51, null, undefined]) {
    assert.equal(lowConfidence({ method: 'ocr', ocrConfidence: confidence }), [0,49.99].includes(confidence))
  }
  assert.equal(lowConfidence({ method: 'direct', ocrConfidence: 0 }), false)
})

test('download state takes priority over extraction', () => {
  for (const [downloadStatus, expected] of Object.entries({
    rejected: 'Rejected', failed: 'Download failed', pending: 'Downloading', done: 'Extraction failed',
  })) assert.equal(status({ downloadStatus, extractionStatus: 'failed' }), expected)
  assert.equal(status({ extractionStatus: 'not_extracted' }), 'Queued')
})
