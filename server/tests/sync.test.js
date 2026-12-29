import { Buffer } from 'node:buffer'
import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { createApp } from './test-app.js'
import { recoverRuns } from '../src/modules/sync/sync.service.js'
import { Email, SyncJob, MailAccount } from '../src/config/models.js'

const { MongoMemoryServer } = mongoMemoryServer

test('AC3 disconnect at 40/100, resume, rollover and failure recovery', { timeout: 120000 }, async t => {
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => { await mongoose.disconnect(); await db.stop() })
  await mongoose.connect(db.getUri())
  await Promise.all([Email.init(), SyncJob.init(), MailAccount.init()])
  const config = { imapHost: 'imap.hostinger.com', imapPort: 993, mailUser: 'sync@example.org', syncSentEnabled: false }
  const waits = []
  const opened = []
  const fetched = []
  let offline = false
  let interrupt = true
  let validity = 1
  let shift = 0
  let count = 100
  let auth = 'connected'
  let bad = 0, quota = false
  let sentPath = 'Localized Sent'
  let progressAtFirstFetch
  const services = {
    isReachable: async () => true, databaseAvailable: async () => true,
    verifyLogin: async () => auth, delay: async ms => waits.push(ms),
    createClient() {
      let sent = false
      function online() {
        if (offline) throw Object.assign(new Error('disconnected'), { code: 'ECONNRESET' })
      }
      function stamp(uid) {
        return new Date(uid - shift > 90 ? '2026-12-23T05:00Z' : '2026-12-20T05:00Z')
      }
      return {
        connect: online, close() {},
        list: async () => [{ specialUse: '\\Sent', specialUseSource: 'extension', path: sentPath }],
        async mailboxOpen(folder, options) {
          assert.deepEqual(options, { readOnly: true })
          opened.push(folder)
          sent = folder !== 'INBOX'
          return { uidValidity: validity, readOnly: true }
        },
        async search(query, options) {
          assert.equal(options.uid, true)
          if (quota && sent) throw Object.assign(new Error('quota'), { serverResponseCode: 'LIMIT' })
          assert.ok(query.all || query.since)
          return Array.from({ length: sent ? 1 : count }, (_, i) => i + 1 + shift)
        },
        async fetchAll(list) {
          const ids = list.split(',').map(Number)
          assert.ok(ids.length <= 50)
          return ids.map(uid => ({ uid, internalDate: stamp(uid) }))
        },
        async fetchOne(uid, query, options) {
          assert.equal(options.uid, true)
          if (interrupt && uid === 41) offline = true
          online()
          if (config.syncSentEnabled && !progressAtFirstFetch) {
            progressAtFirstFetch = await request('/current', null, 200)
          }
          fetched.push(uid)
          const id = uid > 202 ? uid : uid - shift
          assert.deepEqual(query.headers, ['references', 'list-unsubscribe', 'list-id', 'precedence', 'auto-submitted'])
          return { headers: Buffer.from('References: <root@test>\r\n <parent@test>\r\n'), internalDate: stamp(uid), envelope: {
            inReplyTo: '<parent@test>',
            subject: 'mail ' + id, messageId: id === 1 ? '' : '<' + id + '>',
            from: [{ address: 'sender@example.org' }]
          }, bodyStructure: { type: 'text/plain', part: '1' } }
        },
        async download(uid, part, options) {
          assert.equal(options.uid, true)
          assert.equal(part, '1')
          if (+uid === bad) throw new Error('bad mail')
          return { content: Readable.from(['body ' + uid]) }
        }
      }
    }
  }
  const server = createApp('http://localhost:5173', config, services).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/api/sync'
  async function request(path, body, expected) {
    const res = await fetch(url + path, body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    } : {})
    const json = await res.json()
    assert.equal(res.status, expected, JSON.stringify(json))
    return json
  }
  async function finish() {
    for (let i = 0; i < 500; i++) {
      const result = await request('/current', null, 200)
      if (result.status !== 'running') return result
      await wait(30)
    }
    assert.fail('sync timeout')
  }
  const all = { from: null, to: null }
  const today = { from: '2026-12-23', to: '2026-12-23' }
  assert.deepEqual(await finish(), { runId: null, status: 'idle', total: 0, processed: 0, failed: 0 })
  const invalid = { error: { code: 'INVALID_INPUT', message: 'Invalid dates or run ID' } }
  assert.deepEqual(await request('', {}, 400), invalid)
  assert.deepEqual(await request('/invalid/resume', {}, 400), invalid)
  auth = 'WRONG_CREDENTIALS'
  assert.deepEqual(await request('', all, 401), {
    error: { code: 'WRONG_CREDENTIALS', message: 'Check mailbox address and password' },
  })
  assert.equal(await MailAccount.countDocuments(), 0)
  auth = 'connected'
  const run = await request('', all, 202)
  const conflict = await request('', all, 409)
  assert.deepEqual(conflict, { error: { code: 'SYNC_RUNNING', message: 'A sync is already running' } })
  const paused = await finish()
  assert.equal(paused.status, 'paused')
  assert.equal(paused.processed, 40)
  assert.equal(paused.newTotal, 100)
  assert.equal(paused.newProcessed, 40)
  assert.equal(paused.errorMessage, 'Something went wrong. If you are a developer, check the console.')
  assert.deepEqual(waits, Array(10).fill(10000))
  assert.equal(await Email.countDocuments(), 40)
  offline = interrupt = false
  await request('', today, 202)
  assert.equal((await finish()).total, 10)
  await request('/' + run.runId + '/resume', {}, 202)
  const completed = await finish()
  assert.equal(completed.status, 'completed')
  assert.equal(completed.processed, 100)
  assert.equal(completed.newTotal, 90)
  assert.equal(completed.newProcessed, 90)
  assert.equal(await Email.countDocuments({ processingStatus: 'done' }), 100)
  assert.equal(new Set(fetched).size, 100)
  assert.equal(fetched.length, 100)
  await request('', all, 202)
  const repeated = await finish()
  assert.equal(repeated.processed, 100)
  assert.equal(repeated.newTotal, 0)
  assert.equal(repeated.newProcessed, 0)
  assert.equal(fetched.length, 100)
  const saved = await Email.findOne({ uid: 1 })
  assert.equal(saved.inReplyTo, '<parent@test>')
  assert.deepEqual([...saved.references], ['<root@test>', '<parent@test>'])
  assert.ok(opened.every(folder => folder === 'INBOX'))
  validity++
  shift = 200
  count = 2
  config.syncSentEnabled = true
  await request('', all, 202)
  assert.equal((await finish()).total, 3)
  assert.equal(progressAtFirstFetch.newTotal, 3)
  assert.equal(progressAtFirstFetch.newProcessed, 0)
  assert.equal(progressAtFirstFetch.discovering, undefined)
  assert.deepEqual(opened.slice(-2), ['INBOX', 'Localized Sent'])
  assert.equal(await Email.countDocuments(), 101)
  assert.equal(await Email.countDocuments({ uidValidity: '2' }), 3)
  assert.equal(await Email.countDocuments({ direction: 'sent' }), 1)
  count = 4
  bad = 203
  const beforeBadMail = fetched.length
  await request('', all, 202)
  const failedMail = await finish()
  assert.equal(failedMail.status, 'failed')
  assert.equal(failedMail.newTotal, 2)
  assert.equal(failedMail.newProcessed, 1)
  assert.equal(failedMail.failed, 1)
  assert.equal(fetched.slice(beforeBadMail).filter(uid => uid === 203).length, 11)
  assert.equal(fetched.slice(beforeBadMail).filter(uid => uid === 204).length, 1)
  assert.equal((await Email.findOne({ uid: 204 })).bodyText, 'body 204')
  bad = 0
  await request('', all, 202)
  assert.equal((await finish()).failed, 0)
  assert.equal(await Email.countDocuments({ processingStatus: 'failed' }), 0)
  quota = true
  const limitRun = await request('', all, 202)
  const limited = await finish()
  assert.equal(limited.status, 'paused')
  assert.equal(limited.errorMessage, 'Something went wrong. If you are a developer, check the console.')
  const before = waits.length
  await request('/' + limitRun.runId + '/resume', {}, 202)
  assert.equal((await finish()).status, 'paused')
  assert.deepEqual(waits.slice(before), Array(10).fill(10000))
  config.imapHost = 'other.example.invalid'
  await request('/' + limitRun.runId + '/resume', {}, 404)
  config.imapHost = 'imap.hostinger.com'
  quota = false
  sentPath = 'Changed while paused'
  await request('/' + limitRun.runId + '/resume', {}, 202)
  assert.equal((await finish()).status, 'completed')
  assert.equal(opened.at(-1), 'Localized Sent')
  assert.equal((await SyncJob.findOne({ runId: limitRun.runId, folder: 'Sent' })).folderPath, 'Localized Sent')
  await SyncJob.updateMany({ runId: run.runId }, { status: 'running' })
  await recoverRuns()
  assert.equal((await SyncJob.findOne({ runId: run.runId })).status, 'paused')
})
