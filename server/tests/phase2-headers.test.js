const test = require('node:test')
const assert = require('node:assert/strict')
const { Buffer } = require('node:buffer')
const { bulkHeaderFields } = require('../src/modules/mail/bulk-headers')
const { matchBatch, backfillHeaders } = require('../src/modules/mail/header-backfill.service')
const { Email, MailAccount } = require('../src/config/models')

const headerNames = ['list-unsubscribe', 'list-id', 'precedence', 'auto-submitted']

test('bulk headers preserve folded values and distinguish absent headers from unchecked mail', () => {
  assert.deepEqual(bulkHeaderFields(Buffer.from('List-ID: Jobs\r\n\tBoard\r\nAUTO-SUBMITTED: no\r\n')), {
    bulkHeaders: { listUnsubscribe: null, listId: 'Jobs Board', precedence: null, autoSubmitted: 'no' },
    isBulk: true,
  })
  assert.equal(bulkHeaderFields('Auto-Submitted: no; extra=value\r\n').isBulk, false)
  assert.equal(bulkHeaderFields('Auto-Submitted: auto-replied').isBulk, true)
  assert.equal(bulkHeaderFields('Precedence: JUNK').isBulk, true)
  assert.equal(bulkHeaderFields('List-Unsubscribe: ').isBulk, true)
  assert.equal(bulkHeaderFields('').isBulk, false)
  assert.equal(new Email().bulkHeaders, undefined)
})

function scenario() {
  const opened = []
  let folder
  const client = {
    async connect() {},
    async list() { return [{ path: 'INBOX' }, { path: 'Moved' }] },
    close() {},
    async mailboxOpen(path, options) {
      assert.deepEqual(options, { readOnly: true })
      opened.push(path)
      folder = path
      return { readOnly: true, uidValidity: 7 }
    },
    async fetchAll(range, query, options) {
      assert.deepEqual(query, { uid: true, headers: headerNames })
      assert.deepEqual(options, { uid: true })
      return range.split(',').filter(uid => uid !== '3').map(uid => ({
        uid: Number(uid), headers: Buffer.from(folder === 'Moved' ? 'Precedence: bulk\r\n' : ''),
      }))
    },
    async search(query, options) {
      assert.deepEqual(options, { uid: true })
      const id = query.header['message-id']
      if (folder === 'INBOX' && id === '<rollover@test>') return [21]
      if (folder === 'Moved' && id === '<moved@test>') return [22]
      return []
    },
    download() { assert.fail('Only headers may be fetched') },
  }
  const rows = [
    { id: 'same', uid: 1, uidValidity: '7', messageId: '' },
    { id: 'rollover', uid: 2, uidValidity: '6', messageId: '<rollover@test>' },
    { id: 'moved', uid: 3, uidValidity: '7', messageId: '<moved@test>' },
    { id: 'missing', uid: 4, uidValidity: '6', messageId: '<missing@test>' },
  ].map((row, index) => ({ ...row, _id: index + 1 }))
  return { client, opened, rows }
}

test('header-only lookup handles matching UIDs, rollover, relocated mail and missing mail', async () => {
  const { client, opened, rows } = scenario()
  const found = await matchBatch(client, 'INBOX', ['INBOX', 'Moved'], rows)
  assert.deepEqual([...found.keys()], ['same', 'rollover', 'moved'])
  assert.equal(found.get('same').isBulk, false)
  assert.equal(found.get('moved').isBulk, true)
  assert.deepEqual(opened, ['INBOX', 'Moved'])
})

test('backfill saves only the selected account headers and skips successful rows on rerun', async t => {
  const { client, rows } = scenario()
  const saved = new Map()
  const missing = new Set()
  t.mock.method(MailAccount, 'findOne', () => ({ select: () => ({ lean: async () => ({ _id: 'fixture-account' }) }) }))
  const verify = filter => {
    assert.equal(filter.accountId, 'fixture-account')
    assert.deepEqual(filter.bulkHeaders, { $exists: false })
  }
  t.mock.method(Email, 'distinct', async (field, filter) => {
    assert.equal(field, 'folder')
    verify(filter)
    return ['INBOX']
  })
  t.mock.method(Email, 'find', filter => {
    verify(filter)
    return { select: () => ({ sort: () => ({
      limit: async () => filter._id ? [] : rows.filter(row => !saved.has(row._id)),
    }) }) }
  })
  t.mock.method(Email, 'updateOne', async (filter, update) => {
    verify(filter)
    if (update.$set.bulkHeaders) saved.set(filter._id, update.$set)
    else {
      assert.equal(update.$unset.isBulk, '')
      missing.add(filter._id)
    }
    return { modifiedCount: 1 }
  })
  assert.deepEqual(await backfillHeaders({}, () => client), { headersFetched: 3, notFound: 1, bulk: 1 })
  assert.deepEqual([...missing], [4])
  assert.deepEqual(await backfillHeaders({}, () => client), { headersFetched: 0, notFound: 1, bulk: 0 })
})
