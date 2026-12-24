import assert from 'node:assert/strict'
import test from 'node:test'
import { presetDates, mailPath, validRange, fileCounts, unreadLabel } from '../src/mailFilters.js'

test('Kolkata midnight and Monday boundary', () => {
  const sunday = new Date('2026-12-27T18:29:59Z')
  assert.deepEqual(presetDates('This week', sunday), { from: '2026-12-21', to: '2026-12-27' })
  const monday = new Date(+sunday + 1000)
  const dates = { from: '2026-12-28', to: '2026-12-28' }
  assert.deepEqual(presetDates('Today', monday), dates)
  assert.deepEqual(presetDates('This week', monday), dates)
})

test('all dates omit query bounds and retain literal search', () => {
  const dates = presetDates('All')
  assert.deepEqual(dates, { from: null, to: null })
  const path = mailPath({ folder: 'sent', page: 2, query: ' a+[*]&? ', dates })
  assert.equal(path, '/emails?folder=sent&page=2&q=a%2B%5B*%5D%26%3F')
})

test('reject incomplete, impossible and reversed dates', () => {
  for (const from of ['', '2026-02-29', '2026-03-02']) {
    assert.equal(validRange({ from, to: '2026-03-01' }), false)
  }
  assert.equal(validRange({ from: '2026-03-01', to: '2026-03-01' }), true)
})

test('missing flags are unknown and counts exclude empty types', () => {
  assert.deepEqual([true, false, null, undefined].map(unreadLabel), ['Unread kept', 'Read', 'Unknown', 'Unknown'])
  assert.equal(fileCounts({ pdf: 2, doc: 0, docx: 1 }), '2 PDF, 1 DOCX')
  assert.equal(fileCounts({}), '0')
})
