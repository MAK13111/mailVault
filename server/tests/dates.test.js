const test = require('node:test')
const assert = require('node:assert/strict')
const { parseRange, inRange, searchRange } = require('../src/utils/dates')

test('inclusive Monday through today in Kolkata with wider IMAP search', () => {
  const range = parseRange({ from: '2026-12-21', to: '2026-12-23' })
  assert.equal(range.dateFrom.toISOString(), '2026-12-20T18:30:00.000Z')
  assert.equal(range.dateTo.toISOString(), '2026-12-23T18:29:59.999Z')
  assert.equal(inRange(range.dateTo, range), true)
  assert.equal(inRange(+range.dateTo + 1, range), false)
  assert.equal(inRange(+range.dateFrom - 1, range), false)
  assert.deepEqual(searchRange(range), { since: new Date('2026-12-20'), before: new Date('2026-12-25') })
  assert.deepEqual(searchRange(parseRange({ from: null, to: null })), { all: true })
})

test('reject incomplete, impossible and reversed dates', () => {
  for (const body of [{}, { from: null }, { from: '2026-02-29', to: '2026-03-01' },
    { from: '2026-02-02', to: '2026-02-01' }]) assert.equal(parseRange(body), null)
})
