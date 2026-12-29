import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import mongoose from 'mongoose'
import MailAccount from '../mailbox/mail-account.model.js'
import SyncJob from './sync-job.model.js'
import { checkConnection } from '../status/status.service.js'
import { discoverFolder, syncFolder } from './sync-folder.service.js'
import { mailboxFilter, accountId } from '../mailbox/mailbox.service.js'
import { kolkataDate } from '../../utils/dates.js'
import { createClient, loginError } from '../mailbox/mailbox-imap.js'

const retryLimit = 10
const retryInterval = 10000
const syncFailureMessage = 'Something went wrong. If you are a developer, check the console.'

function successfulNewMails(job) {
  // The stored count includes failed attempts from the same folder.
  return job.newTotal == null ? 0 : job.newProcessed - job.failedCount
}

async function syncJobs(client, jobs, config) {
  const plans = []
  let selectedFolder
  let failure
  for (const job of jobs) {
    try {
      const plan = await discoverFolder(client, job, config)
      plans.push({ job, plan })
      selectedFolder = plan.identity.folder
    } catch (error) {
      if (client.connectionError || client.usable === false) throw client.connectionError || error
      failure = error
      selectedFolder = undefined
      break
    }
  }
  for (const { job, plan } of plans) {
    const error = await syncFolder(client, job, plan, config, selectedFolder)
    if (plan.pending.length) selectedFolder = plan.identity.folder
    failure ||= error
  }
  return failure
}

function failureCode(error) {
  if (error.code === 'SENT_FOLDER_UNAVAILABLE') return error.code
  if (['ENOSPC', 'EDQUOT'].includes(error.code)) return 'DISK_FULL'
  const code = loginError(error)
  if (code === 'CONNECTION_LIMIT') return code
  if (mongoose.connection.readyState !== 1 || error.name?.startsWith('Mongo')) return 'DB_UNAVAILABLE'
  return code
}

function logSyncFailure(runId, code, error) {
  const frames = error.stack?.split('\n').slice(1).filter(line => /^\s+at /.test(line))
  console.error('Email sync failed.', { runId, code, stack: frames?.join('\n') })
}

async function runJobs(runId, config, services) {
  for (let attempt = 0; ; attempt++) {
    let client
    let failure
    try {
      client = (services.createClient || createClient)(config)
      await client.connect()
      const jobs = await SyncJob.find({ runId, status: 'running' }).sort({ folder: 1 })
      failure = await syncJobs(client, jobs, config)
    } catch (error) {
      failure = client?.connectionError || error
    } finally {
      try { client?.close() } catch (error) { failure ||= error }
    }
    if (!failure) return
    if (attempt < retryLimit) {
      await (services.delay || delay)(retryInterval)
      continue
    }
    const code = failureCode(failure)
    logSyncFailure(runId, code, failure)
    const status = ['WRONG_CREDENTIALS', 'INTERNAL'].includes(code) ? 'failed' : 'paused'
    await SyncJob.updateMany({ runId, status: 'running' }, {
      status, errorMessage: syncFailureMessage, finishedAt: status === 'failed' ? new Date() : null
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
    const runId = interrupted
    if (!runId) return
    await SyncJob.updateMany({ runId, status: 'running' },
      { status: 'paused', errorMessage: syncFailureMessage })
    if (interrupted === runId) interrupted = undefined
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
      runJobs(runId, config, services || {}).catch(error => {
        logSyncFailure(runId, failureCode(error), error)
        interrupted = runId
      })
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
    const sum = key => jobs.reduce((total, job) => total + (job[key] ?? 0), 0)
    const error = jobs.find(job => job.errorMessage)
    const discovering = jobs.some(job => job.status === 'running' && job.newTotal == null)
    return { runId, status, total: sum('totalFound'), processed: sum('processedCount'),
      failed: sum('failedCount'), ...(discovering && { discovering }),
      ...(jobs.some(job => job.newTotal != null) && {
        newTotal: sum('newTotal'),
        newProcessed: jobs.reduce((total, job) => total + successfulNewMails(job), 0)
      }),
      ...(error && { errorMessage: error.errorMessage }) }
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
    if (job.newTotal != null) {
      run.newTotal = (run.newTotal ?? 0) + job.newTotal
      run.newProcessed = (run.newProcessed ?? 0) + successfulNewMails(job)
    }
    if (job.status === 'running') run.status = 'running'
    if (job.status === 'paused') run.errorMessage ||= job.errorMessage || ''
  }
  return { items: Array.from(runs.values()).filter(run => run.status === 'paused') }
}
export { syncController, recoverRuns, failureCode, paused }
