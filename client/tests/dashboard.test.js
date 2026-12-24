import test from 'node:test'
import assert from 'node:assert/strict'
import { chartStep, percentage, retryRequest } from '../src/dashboardData.js'

test('axis fits the larger series and handles an empty week', () => {
  assert.equal(chartStep([{ mails: 0, files: 0 }]), 1)
  assert.equal(chartStep([{ mails: 20, files: 102 }]), 40)
  assert.equal(chartStep([{ mails: 900, files: 10 }]), 300)
})

test('unique file percentages have a zero-safe denominator', () => {
  assert.equal(percentage(0, 0), '0.0')
  assert.equal(percentage(432, 614), '70.4')
})

test('combined mail and download failures use the supplied single date', () => {
  const body = { from: '2026-12-23', to: '2026-12-23' }
  const [path, options] = retryRequest({ type: 'mail', attachmentId: '123', retry: { path: '/api/sync', body } })
  assert.equal(path, '/sync')
  assert.equal(options.method, 'POST')
  assert.deepEqual(JSON.parse(options.body), body)
})

test('file retries have no body and reject mismatched targets', () => {
  const row = { type: 'download', attachmentId: '123', retry: { path: '/api/attachments/123/retry', body: null } }
  assert.deepEqual(retryRequest(row), ['/attachments/123/retry', { method: 'POST' }])
  assert.throws(() => retryRequest({ ...row, attachmentId: '456' }))
})
