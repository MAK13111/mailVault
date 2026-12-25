const { randomUUID } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const mongoose = require('mongoose')
const MailAccount = require('../mailbox/mail-account.model')
const SyncJob = require('./sync-job.model')
const { checkConnection } = require('../status/status.service')
const { syncFolder } = require('./sync-folder.service')
const { mailboxFilter, accountId } = require('../mailbox/mailbox.service')
const { kolkataDate } = require('../../../utils/dates')
const { createClient, loginError } = require('../mailbox/mailbox-imap')

function failureCode(error) {
  if (error.code === 'SENT_FOLDER_UNAVAILABLE') return error.code
  if (['ENOSPC', 'EDQUOT'].includes(error.code)) return 'DISK_FULL'
  const code = loginError(error)
  if (code === 'CONNECTION_LIMIT') return code
  if (mongoose.connection.readyState !== 1 || error.name?.startsWith('Mongo')) return 'DB_UNAVAILABLE'
  return code
}

async function runJobs(runId, config, services) {
  const waits = [2000, 8000, 30000]
  for (let attempt = 0; ; attempt++) {
    let client
    let code
    let message
    try {
      client = (services.createClient || createClient)(config)
      await client.connect()
      const jobs = await SyncJob.find({ runId, status: 'running' }).sort({ folder: 1 })
      for (const job of jobs) await syncFolder(client, job, config)
      return
    } catch (error) {
      code = failureCode(client?.connectionError || error)
      message = code === 'SENT_FOLDER_UNAVAILABLE' ? error.message : code
    } finally {
      client?.close()
    }
    if (code === 'OFFLINE' && attempt < waits.length) {
      await (services.delay || delay)(waits[attempt])
      continue
    }
    const status = ['WRONG_CREDENTIALS', 'INTERNAL'].includes(code) ? 'failed' : 'paused'
    await SyncJob.updateMany({ runId, status: 'running' }, {
      status, errorMessage: message, finishedAt: status === 'failed' ? new Date() : null
    })
    return
  }
}

async function recoverRuns() {
  await SyncJob.updateMany({ status: 'running' }, { status: 'paused', errorMessage: 'INTERRUPTED' })
}

function syncController(config, services) {
  let busy = false
  let currentId
  let interrupted
  async function recover() {
    if (!interrupted) return
    await SyncJob.updateMany({ runId: interrupted, status: 'running' },
      { status: 'paused', errorMessage: 'DB_UNAVAILABLE' })
    interrupted = undefined
  }

  async function start(range, resumeId) {
    if (busy) return { error: 'SYNC_RUNNING' }
    busy = true
    let launched = false
    try {
      await recover()
      const mailbox = mailboxFilter(config)
      const account = resumeId ? await MailAccount.findOne(mailbox) : null
      if (resumeId && !account) return { error: 'NOT_FOUND' }
      const state = await checkConnection(config, services)
      if (state !== 'connected') return { error: state }
      const runId = resumeId || 'run_' + randomUUID()
      if (resumeId) {
        const result = await SyncJob.updateMany({ runId, accountId: account.id, status: 'paused' },
          { status: 'running', errorMessage: '', startedAt: new Date() })
        if (!result.matchedCount) return { error: 'NOT_FOUND' }
      } else {
        const account = await MailAccount.findOneAndUpdate(mailbox,
          { connectionStatus: 'connected', lastCheckedAt: new Date() }, { upsert: true, returnDocument: 'after' })
        const folders = config.syncSentEnabled ? ['INBOX', 'Sent'] : ['INBOX']
        await SyncJob.insertMany(folders.map(folder => ({ runId, accountId: account.id, folder, ...range })))
      }
      currentId = runId
      launched = true
      runJobs(runId, config, services || {}).catch(() => { interrupted = runId })
        .finally(() => { busy = false })
      return { runId, status: 'running' }
    } finally {
      if (!launched) busy = false
    }
  }

  async function current() {
    await recover()
    const account = await MailAccount.findOne(mailboxFilter(config))
    const latest = account && await SyncJob.findOne({ accountId: account.id }).sort({ startedAt: -1, _id: -1 })
    const runId = currentId || latest?.runId || null
    const jobs = runId ? await SyncJob.find({ runId }).lean() : []
    const status = ['running', 'paused', 'failed', 'completed'].find(s => jobs.some(j => j.status === s)) || 'idle'
    const sum = key => jobs.reduce((total, job) => total + job[key], 0)
    const error = jobs.find(job => job.errorMessage)
    return { runId, status, total: sum('totalFound'), processed: sum('processedCount'),
      failed: sum('failedCount'), ...(error && { errorMessage: error.errorMessage }) }
  }
  async function exclusive(action) {
    if (busy) return { error: 'SYNC_RUNNING' }
    busy = true
    try { return await action() } finally { busy = false }
  }

  return { start, current, exclusive }
}

async function paused(config) {
  const account = await accountId(config)
  if (!account) return { items: [] }
  const ids = await SyncJob.distinct('runId', { accountId: account, status: 'paused' })
  const jobs = await SyncJob.find({ accountId: account, runId: { $in: ids } }).sort({ startedAt: -1, _id: -1 }).lean()
  const runs = new Map()
  for (const job of jobs) {
    if (!runs.has(job.runId)) runs.set(job.runId, {
      runId: job.runId, status: 'paused', from: job.dateFrom ? kolkataDate(job.dateFrom) : null,
      to: job.dateTo ? kolkataDate(job.dateTo) : null, total: 0, processed: 0, failed: 0, errorMessage: ''
    })
    const run = runs.get(job.runId)
    run.total += job.totalFound
    run.processed += job.processedCount
    run.failed += job.failedCount
    if (job.status === 'running') run.status = 'running'
    if (job.status === 'paused') run.errorMessage ||= job.errorMessage || ''
  }
  return { items: Array.from(runs.values()).filter(run => run.status === 'paused') }
}

module.exports = { syncController, recoverRuns, failureCode, paused }
