import { connectionErrors } from '../../constants/connection-errors.js'
import { failureCode, paused } from './sync.service.js'

function combinedSync(mailboxes) {
  let batch
  let starting = false

  async function start(range, resumeId) {
    if (starting) return { error: 'SYNC_RUNNING' }
    starting = true
    try {
      let selected = mailboxes
      if (resumeId) {
        const suspended = await Promise.all(mailboxes.map(mailbox => paused(mailbox.config)))
        selected = mailboxes.filter((_mailbox, index) => suspended[index].items.some(run => run.runId === resumeId))
        if (!selected.length) return { error: 'NOT_FOUND' }
      }
      const results = await Promise.all(selected.map(async ({ config, sync }) => {
        try {
          return { email: config.mailUser, ...await sync.start(range, resumeId) }
        } catch (error) {
          return { email: config.mailUser, error: failureCode(error) }
        }
      }))
      const runIds = results.filter(result => result.runId).map(result => result.runId)
      const failures = results.filter(result => result.error)
      if (!runIds.length) return { error: failures[0]?.error || 'INTERNAL' }
      const warning = failures.map(result =>
        result.email + ': ' + (connectionErrors[result.error]?.[1] || 'Sync could not start')).join(' · ')
      batch = { runIds, warning }
      return { runId: runIds.join('+'), status: 'running' }
    } finally {
      starting = false
    }
  }

  async function current() {
    const runs = (await Promise.all(mailboxes.map(async ({ config, sync }) => ({
      email: config.mailUser, ...await sync.current(),
    })))).filter(run => run.runId)
    if (batch && (runs.some(run => run.status === 'running' && !batch.runIds.includes(run.runId)) ||
        !runs.some(run => batch.runIds.includes(run.runId)))) batch = undefined
    const selected = batch ? runs.filter(run => batch.runIds.includes(run.runId)) : runs
    const sum = key => selected.reduce((total, run) => total + (run[key] ?? 0), 0)
    const status = ['running', 'paused', 'failed', 'completed'].find(value => selected.some(run => run.status === value)) || 'idle'
    const errorMessage = selected.filter(run => run.errorMessage).map(run => run.email + ': ' + run.errorMessage).join(' · ')
    return {
      runId: selected.map(run => run.runId).join('+') || null,
      status, total: sum('total'), processed: sum('processed'), failed: sum('failed'),
      ...(selected.some(run => run.discovering) && { discovering: true }),
      ...(selected.length > 0 && selected.every(run => run.newTotal != null || run.discovering) &&
        { newTotal: sum('newTotal'), newProcessed: sum('newProcessed') }),
      ...(errorMessage && { errorMessage }),
      ...(batch?.warning && { warning: batch.warning }),
    }
  }

  async function pausedRuns() {
    const lists = await Promise.all(mailboxes.map(async ({ config }) =>
      (await paused(config)).items.map(run => ({ ...run, mailbox: config.mailUser }))))
    return { items: lists.flat() }
  }

  return { start, current, paused: pausedRuns }
}

export { combinedSync }
