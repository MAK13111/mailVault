const test = require('node:test')
const assert = require('node:assert/strict')
const { AiRequest } = require('../src/config/models')
const { purgeRawResponses } = require('../src/modules/brainer/ai-retention.service')

test('only raw responses older than 30 days are unset', async t => {
  const records = [
    { createdAt: new Date('2026-11-23T12:00:00Z'), rawResponse: 'old fake text', output: { category: 'others' }, status: 'success' },
    { createdAt: new Date('2026-11-25T12:00:00Z'), rawResponse: 'new fake text', output: { category: 'resume' }, status: 'success' },
    { createdAt: new Date('2026-11-24T12:00:00Z'), rawResponse: 'boundary fake text', status: 'invalid_output' },
  ]
  t.mock.method(AiRequest, 'updateMany', async (filter, update) => {
    assert.deepEqual(filter, {
      createdAt: { $lt: new Date('2026-11-24T12:00:00Z') },
      rawResponse: { $exists: true },
    })
    assert.deepEqual(update, { $unset: { rawResponse: '' } })
    for (const row of records) if (row.createdAt < filter.createdAt.$lt) delete row.rawResponse
    return { modifiedCount: 1 }
  })
  await purgeRawResponses(new Date('2026-12-24T12:00:00Z'))
  assert.equal(records.length, 3)
  assert.equal(records[0].rawResponse, undefined)
  assert.equal(records[0].status, 'success')
  assert.deepEqual(records[0].output, { category: 'others' })
  assert.equal(records[1].rawResponse, 'new fake text')
  assert.equal(records[2].rawResponse, 'boundary fake text')
  assert.ok(AiRequest.schema.indexes().every(([, options]) => options.expireAfterSeconds === undefined))
})
