import { Buffer } from 'node:buffer'
import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readConfig } from '../src/config/env.js'
import { fields } from '../src/modules/mail/mail-parser.js'
import { createClient, resolveSentFolder, openFolder, loginError } from '../src/modules/mailbox/mailbox-imap.js'
import { accountId, mailboxFilter } from '../src/modules/mailbox/mailbox.service.js'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

test('mailbox identity scopes saved data by address, host and port and excludes unrelated accounts', async t => {
  const { MailAccount } = require('../src/config/models.js')
  const id = '0123456789abcdef01234567'
  const config = { mailUser: 'archive@example.org', imapHost: 'mail.example.org', imapPort: 1993 }
  const stored = mailboxFilter(config)
  const queries = []
  t.mock.method(MailAccount, 'findOne', query => {
    queries.push(query)
    return { select(fields) {
      assert.equal(fields, '_id')
      return { lean: async () => Object.keys(stored).every(key => query[key] === stored[key]) ? { _id: id } : null }
    } }
  })
  assert.equal(await accountId(config), id)
  assert.equal(await accountId({ ...config, imapPort: 993 }), null)
  assert.equal(await accountId({ mailUser: config.mailUser }), null)
  assert.deepEqual(queries, [
    { email: config.mailUser, imapHost: config.imapHost, imapPort: 1993 },
    { email: config.mailUser, imapHost: config.imapHost, imapPort: 993 },
    { email: config.mailUser, imapHost: null, imapPort: null },
  ])
})

test('configured mailbox uses implicit TLS and an unchanged password', () => {
  const env = {
    MAIL_USER: ' Test@Example.org ', MAIL_PASSWORD: ' pass phrase ', IMAP_HOST: 'IMAP.Hostinger.com',
    MONGODB_URI: 'mongodb://localhost/test', IMAP_SENT_FOLDER: 'Sent mail',
  }
  const config = readConfig(env)
  assert.deepEqual(mailboxFilter(config), { email: 'test@example.org', imapHost: 'imap.hostinger.com', imapPort: 993 })
  assert.equal(config.imapSentFolder, 'Sent mail')
  assert.throws(() => readConfig({ ...env, IMAP_PORT: '65536' }), /IMAP_PORT/)
  assert.throws(() => readConfig({ ...env, MAIL_PASSWORD: '' }), /MAIL_PASSWORD/)
  class Client extends EventEmitter {
    constructor(options) {
      super()
      assert.equal(options.host, 'imap.hostinger.com')
      assert.equal(options.port, 993)
      assert.equal(options.secure, true)
      assert.equal(options.tls.rejectUnauthorized, true)
      assert.equal(options.auth.pass, ' pass phrase ')
    }
    close() {}
  }
  assert.ok(createClient(config, Client) instanceof Client)
})

test('Sent flag wins, with a validated configured fallback', async () => {
  const client = {
    list: async () => [
      { path: 'Sent mail' },
      { path: 'Envoyes', flags: new Set(['\\Sent']) },
      { path: 'Group', flags: new Set(['\\Noselect']), specialUse: '\\Sent' },
    ],
    mailboxOpen: async (path, options) => {
      assert.equal(path, 'Sent mail')
      assert.deepEqual(options, { readOnly: true })
      return { uidValidity: 123n, readOnly: true }
    },
  }
  assert.equal(await resolveSentFolder(client, 'Sent mail'), 'Envoyes')
  client.list = async () => [{ path: 'INBOX' },
    { path: 'Guess', specialUse: '\\Sent', specialUseSource: 'name' }, { path: 'Sent mail' }]
  assert.equal(await resolveSentFolder(client, 'Sent mail'), 'Sent mail')
  assert.equal(await openFolder(client, 'Sent mail'), '123')
  await assert.rejects(resolveSentFolder(client, 'Missing'), /Available folders: INBOX, Guess, Sent mail/)
})

test('threading fields retain ordered references from folded headers', () => {
  const mail = fields({
    envelope: { inReplyTo: '<parent@test>' },
    headers: Buffer.from('rEfErEnCeS: <root@test>\r\n\t<parent@test> <root@test>\r\nX-Other: <other@test>\r\n'),
  })
  assert.deepEqual(mail.references, ['<root@test>', '<parent@test>'])
  assert.equal(mail.inReplyTo, '<parent@test>')
  assert.deepEqual(fields({}).references, [])
})

test('connection limit is distinguished from generic failures', () => {
  assert.equal(loginError({ serverResponseCode: 'LIMIT' }), 'CONNECTION_LIMIT')
  assert.equal(loginError(new Error('Maximum number of connections reached')), 'CONNECTION_LIMIT')
  assert.equal(loginError({ serverResponseCode: 'OVERQUOTA' }), 'INTERNAL')
  assert.equal(loginError({ authenticationFailed: true }), 'WRONG_CREDENTIALS')
})

test('sync retries, logs exhausted failures and resumes its saved folder', { timeout: 8000 }, async t => {
  const { MailAccount, SyncJob } = require('../src/config/models.js')
  const { syncController } = require('../src/modules/sync/sync.service.js')
  const { setImmediate: tick } = require('node:timers/promises')
  const jobs = []
  const account = { id: 'test-account' }
  const config = { mailUser: 'test@example.org', imapHost: 'imap.hostinger.com', imapPort: 993, syncSentEnabled: true }
  const filter = mailboxFilter(config)
  let limited = true
  let listCalls = 0
  let recoverAt
  const opened = []
  const waits = []
  const logged = t.mock.method(console, 'error', () => {})
  const match = (job, query) => Object.entries(query).every(([key, value]) => job[key] === value)

  t.mock.method(MailAccount, 'findOne', async query => query.imapHost === filter.imapHost ? account : null)
  t.mock.method(MailAccount, 'findOneAndUpdate', async query => {
    assert.deepEqual(query, filter)
    return account
  })
  t.mock.method(SyncJob, 'insertMany', async rows => {
    for (const row of rows) jobs.push({
      ...row, _id: 'job-' + jobs.length, status: 'running',
      totalFound: 0, processedCount: 0, failedCount: 0, async save() {},
    })
  })
  t.mock.method(SyncJob, 'findOne', query => ({ sort: async () => jobs.find(job => match(job, query)) }))
  t.mock.method(SyncJob, 'find', query => ({
    sort: async () => jobs.filter(job => match(job, query)),
    lean: async () => jobs.filter(job => match(job, query)),
  }))
  t.mock.method(SyncJob, 'updateMany', async (query, changes) => {
    const rows = jobs.filter(job => match(job, query))
    rows.forEach(job => Object.assign(job, changes))
    return { matchedCount: rows.length }
  })
  t.mock.method(SyncJob, 'updateOne', async (query, changes) => Object.assign(jobs.find(job => match(job, query)), changes))

  const controller = syncController(config, {
    isReachable: async () => true, databaseAvailable: async () => true, verifyLogin: async () => 'connected',
    async delay(ms) {
      waits.push(ms)
      if (waits.length === recoverAt) limited = false
    },
    createClient: () => ({
      async connect() {}, close() {},
      list: async () => {
        listCalls++
        return [{ path: 'Stored Sent', flags: new Set(['\\Sent']) }]
      },
      async mailboxOpen(path, options) {
        assert.deepEqual(options, { readOnly: true })
        opened.push(path)
        if (limited && path !== 'INBOX') throw new Error('Too many connections')
        return { readOnly: true, uidValidity: 1n }
      },
      search: async () => [],
    }),
  })
  const run = await controller.start({ dateFrom: null, dateTo: null })
  await tick()
  const failed = await controller.current()
  assert.equal(failed.status, 'paused')
  assert.equal(failed.errorMessage, 'Something went wrong. If you are a developer, check the console.')
  assert.deepEqual(waits, Array(10).fill(10000))
  assert.equal(logged.mock.callCount(), 1)
  const [, diagnostic] = logged.mock.calls[0].arguments
  assert.equal(diagnostic.runId, run.runId)
  assert.equal(diagnostic.code, 'CONNECTION_LIMIT')
  assert.match(diagnostic.stack, /mailboxOpen/)
  assert.doesNotMatch(diagnostic.stack, /Too many connections/)
  assert.equal(jobs[1].folderPath, 'Stored Sent')
  config.imapHost = 'other.example.org'
  assert.deepEqual(await controller.start(null, run.runId), { error: 'NOT_FOUND' })
  recoverAt = 12
  config.imapHost = filter.imapHost
  assert.equal((await controller.start(null, run.runId)).status, 'running')
  await tick()
  assert.equal((await controller.current()).status, 'completed')
  assert.equal(listCalls, 1)
  assert.deepEqual(waits, Array(12).fill(10000))
  assert.equal(logged.mock.callCount(), 1)
  assert.deepEqual(opened, ['INBOX', ...Array(14).fill('Stored Sent')])
})

test('HTML-only mail is converted to plain text by the installed parser', async () => {
  const { Readable } = require('node:stream')
  const { readBody } = require('../src/modules/mail/mail-parser.js')
  const client = {
    async download(uid, part, options) {
      assert.equal(uid, '12')
      assert.equal(part, '2')
      assert.deepEqual(options, { uid: true })
      return { content: Readable.from([
        '<html><body><p>Files &amp; notes</p>' +
        '<p><a href="https://example.test/archive">Open archive</a></p>' +
        '<style>.internal { color: red }</style></body></html>',
      ]) }
    },
  }
  const body = await readBody(client, 12, [{ type: 'text/html', part: '2' }])
  assert.match(body, /Files & notes/)
  assert.match(body, /Open archive \[https:\/\/example\.test\/archive\]/)
  assert.doesNotMatch(body, /<p>|.internal/)
})
