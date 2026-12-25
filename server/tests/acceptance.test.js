import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { setTimeout as wait } from 'node:timers/promises'
import { performance } from 'node:perf_hooks'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import { createApp } from '../src/scripts/server.js'
import { createQueue } from '../src/modules/attachment/extraction-queue.service.js'
import { runReader } from '../src/modules/attachment/extract.js'
import { prepareStorage } from '../src/modules/attachment/storage.service.js'
import models from '../src/config/models.js'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { MongoMemoryServer } = mongoMemoryServer

const real = process.env.REAL_READERS === '1'
const all = { from: null, to: null }
const today = { from: '2026-12-23', to: '2026-12-23' }

test('M7 API acceptance and local performance', { timeout: 240000 }, async t => {
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'reader-acceptance-'))
  t.after(async () => {
    await mongoose.disconnect()
    await db.stop()
    await fs.rm(root, { recursive: true, force: true })
  })
  await mongoose.connect(db.getUri())
  await Promise.all(Object.values(models).map(model => model.init()))
  await prepareStorage(root)
  const pdf = await fs.readFile(path.join(import.meta.dirname, 'fixtures', 'mixed.pdf'))
  const config = { storagePath: root, mailUser: 'local@example.invalid', syncSentEnabled: false, ocrEnabled: true }
  let extractions = 0
  let ocrMs
  config.queue = createQueue(config, async input => {
    extractions++
    if (!real) return { result: { text: 'Fixture', charCount: 7, method: 'pdf_text' } }
    const start = performance.now()
    const response = await runReader(input)
    ocrMs = performance.now() - start
    return response
  })
  let authenticated = false
  let count = 100
  let attempts = 0
  const fetched = []
  const flags = Array.from({ length: 126 }, (_, i) => i % 2 ? ['\\Seen'] : [])
  const before = flags.map(row => [...row])
  const stamp = uid => new Date(uid > 100 ? '2026-12-23T05:00:00Z' : '2026-12-20T05:00:00Z')
  const services = {
    isReachable: async () => true, databaseAvailable: async () => true,
    verifyLogin: async () => { attempts++; return authenticated ? 'connected' : 'WRONG_CREDENTIALS' },
    createClient() {
      let readOnly = false
      return {
        connect() {}, close() {},
        async mailboxOpen(folder, options) {
          assert.equal(folder, 'INBOX')
          readOnly = options.readOnly
          assert.equal(readOnly, true)
          return { uidValidity: 77, readOnly }
        },
        async search(query) {
          return Array.from({ length: count }, (_, i) => i + 1)
            .filter(uid => query.all || (stamp(uid) >= query.since && stamp(uid) < query.before))
        },
        async fetchAll(list) {
          return list.split(',').map(Number).map(uid => ({ uid, internalDate: stamp(uid) }))
        },
        async fetchOne(uid) {
          fetched.push(uid)
          const childNodes = [{ part: '1', type: 'text/plain' }]
          if (uid > 100) childNodes.push({ part: '2', type: 'application/pdf',
            disposition: 'attachment', dispositionParameters: { filename: 'resume-' + uid + '.pdf' } })
          return { uid, internalDate: stamp(uid), flags: new Set(flags[uid - 1]),
            envelope: { messageId: '<' + uid + '@example.invalid>', subject: 'Message ' + uid },
            bodyStructure: { childNodes } }
        },
        async download(uid, part, options) {
          assert.equal(options.uid, true)
          if (!readOnly) flags[Number(uid) - 1] = ['\\Seen']
          return { content: Readable.from([part === '2' ? pdf : 'Message body ' + uid]) }
        }
      }
    }
  }
  const server = createApp('http://localhost:5173', config, services).listen(0, '127.0.0.1')
  t.after(async () => { server.close(); await config.queue.stop() })
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/api'
  async function api(route, body, expected = body ? 202 : 200) {
    const response = await fetch(url + route, body ? {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    } : {})
    assert.equal(response.status, expected, route)
    return response.json()
  }
  async function sync(range) {
    const run = await api('/sync', range)
    for (let i = 0; i < 1500; i++) {
      const progress = await api('/sync/current')
      assert.equal(progress.runId, run.runId)
      if (progress.status === 'running') { await wait(25); continue }
      assert.equal(progress.status, 'completed', JSON.stringify(progress))
      assert.equal(progress.failed, 0)
      await config.queue.idle()
      return progress.processed
    }
    assert.fail('Sync did not finish')
  }
  async function snapshot() {
    const records = {}
    for (const key of ['Email', 'Attachment', 'ExtractedContent']) {
      records[key] = (await models[key].find().select('_id').sort({ _id: 1 })).map(row => row.id)
    }
    records.files = (await fs.readdir(root, { recursive: true })).sort()
    return records
  }

  await t.test('AC7 wrong password saves nothing', async () => {
    const rejected = await api('/sync', all, 401)
    assert.equal(rejected.error.code, 'WRONG_CREDENTIALS')
    assert.match(rejected.error.message, /password/i)
    assert.equal(attempts, 1)
    for (const model of Object.values(models)) assert.equal(await model.countDocuments(), 0)
    assert.deepEqual(await fs.readdir(root), ['.tmp'])
  })
  authenticated = true
  assert.equal((await api('/status')).connectionStatus, 'connected')
  count = 102
  await t.test('AC4 identical PDFs produce two references and one extraction', async () => {
    assert.equal(await sync(today), 2)
    const list = await api('/attachments')
    assert.equal(list.total, 2)
    assert.equal(list.items[0].fileId, list.items[1].fileId)
    assert.notEqual(list.items[0].id, list.items[1].id)
    const file = await fetch(url + '/files/' + list.items[0].fileId)
    assert.deepEqual(require('node:buffer').Buffer.from(await file.arrayBuffer()), pdf)
    assert.equal((await fs.readdir(root)).filter(name => name.startsWith('file_')).length, 1)
    assert.equal(extractions, 1)
    assert.equal(await models.ExtractedContent.countDocuments(), 1)
  })
  await t.test('AC5 real scanned page through API', { skip: real ? false : 'Run test:acceptance:real with installed readers' }, async () => {
    const item = (await api('/attachments')).items[0]
    const detail = await api('/attachments/' + item.id)
    assert.equal(detail.method, 'ocr')
    assert.match(detail.text, /Application received[\s\S]*MAIL READER TEST/i)
    t.diagnostic('Mixed PDF including one OCR page and worker startup: ' + ocrMs.toFixed(1) + ' ms')
    assert.ok(ocrMs < 15000)
  })
  await t.test('AC2 Today then All imports the 100 older messages once', async () => {
    const start = performance.now()
    assert.equal(await sync(all), 102)
    const rate = 6000000 / (performance.now() - start)
    t.diagnostic(os.cpus()[0].model + ', ' + os.cpus().length + ' logical CPUs, ' +
      Math.round(os.totalmem() / 1073741824) + ' GiB, ' + process.version)
    t.diagnostic('100 new attachment-free messages: ' + rate.toFixed(1) + ' messages/min')
    assert.ok(rate >= 60)
    assert.equal((await api('/emails')).total, 102)
    assert.deepEqual(fetched.slice().sort((a,b) => a-b), Array.from({ length: 102 }, (_, i) => i + 1))
  })
  await t.test('AC1 repeated range preserves IDs, storage and extraction count', async () => {
    const previous = await snapshot()
    assert.equal(await sync(all), 102)
    assert.deepEqual(await snapshot(), previous)
    assert.equal(extractions, 1)
    assert.equal(fetched.length, 102)
  })
  count = 126
  assert.equal(await sync(all), count)
  await t.test('AC6 read and unread flags remain unchanged', () => assert.deepEqual(flags, before))
  await t.test('25-row lists complete under 500 ms', async () => {
    for (const route of ['/emails', '/attachments']) {
      const samples = []
      for (let i = 0; i < 20; i++) {
        const start = performance.now()
        const response = await api(route)
        samples.push(performance.now() - start)
        assert.equal(response.items.length, 25)
      }
      samples.sort((a,b) => a-b)
      t.diagnostic(route + ' (20 requests): p95 ' + samples[18].toFixed(1) + ' ms, max ' + samples[19].toFixed(1) + ' ms')
      assert.ok(samples[19] < 500)
    }
  })
})
