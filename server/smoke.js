import path from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { readConfig } from './src/config/env.js'
import { createClient, openFolder, resolveSentFolder } from './src/modules/mailbox/mailbox-imap.js'
import { parseRange, searchRange, inRange } from './src/utils/dates.js'
import dotenv from 'dotenv'

async function flags(config, range) {
  const client = createClient(config)
  const values = new Map()
  try {
    await client.connect()
    for (const folder of config.syncSentEnabled ? ['INBOX', await resolveSentFolder(client, config.imapSentFolder)] : ['INBOX']) {
      const validity = await openFolder(client, folder)
      const ids = await client.search(searchRange(range), { uid: true })
      for (let i = 0; i < ids.length; i += 50) {
        const batch = ids.slice(i, i + 50).join(',')
        const rows = await client.fetchAll(batch, { flags: true, internalDate: true, uid: true }, { uid: true })
        for (const row of rows) {
          if (inRange(row.internalDate, range)) values.set([folder, validity, row.uid].join('/'), row.flags.has('\\Seen'))
        }
      }
    }
    return values
  } finally {
    client.close()
  }
}

async function smoke() {
  dotenv.config({ path: path.join(import.meta.dirname, '.env'), quiet: true })
  const day = process.argv[2]
  const dates = { from: day, to: day }
  const range = parseRange(dates)
  if (!range || process.argv[3] !== '--test-mailbox') throw new Error()
  const config = readConfig(process.env)
  async function request(route, body) {
    const response = await fetch('http://127.0.0.1:' + config.port + '/api' + route, {
      redirect: 'error', signal: AbortSignal.timeout(45000),
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    })
    assert.ok(response.ok)
    return response
  }
  const json = async (route, body) => (await request(route, body)).json()
  assert.equal((await json('/status')).connectionStatus, 'connected')
  const before = await flags(config, range)
  assert.equal(new Set(before.values()).size, 2)
  const run = await json('/sync', dates)
  let progress
  for (let attempt = 0; attempt < 300; attempt++) {
    progress = await json('/sync/current')
    assert.equal(progress.runId, run.runId)
    if (progress.status !== 'running') break
    await wait(1000)
  }
  assert.equal(progress.status, 'completed')
  assert.equal(progress.failed, 0)
  assert.equal(progress.total, before.size)
  assert.deepEqual(await flags(config, range), before)
  const mail = await json('/emails?from=' + day + '&to=' + day)
  assert.ok(mail.total >= before.size)
  const list = await json('/attachments')
  const item = list.items.find(row => row.downloadStatus === 'done' && inRange(new Date(row.receivedAt), range))
  assert.ok(item)
  const detail = await json('/attachments/' + item.id)
  const bytes = await (await request('/files/' + item.fileId)).arrayBuffer()
  assert.equal(bytes.byteLength, detail.sizeBytes)
  console.log('Read-only test mailbox smoke check passed. Message count:', before.size)
}

smoke().catch(() => {
  console.error('Smoke check failed. Check setup, server status and test mailbox prerequisites in README.md.')
  process.exitCode = 1
})
