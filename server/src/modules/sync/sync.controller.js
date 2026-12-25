const { parseRange } = require('../../../utils/dates')
const { failureCode, paused } = require('./sync.service')
const { connectionErrors: errors } = require('../../constants/connection-errors')

const messages = {
  ...errors, INVALID_INPUT: [400, 'Invalid dates or run ID'], NOT_FOUND: [404, 'Paused run not found'],
  SYNC_RUNNING: [409, 'A sync is already running'], INTERNAL: [500, 'Sync request failed']
}

function respond(action, success) {
  return async (req, res) => {
    let code
    try {
      const result = await action(req)
      if (!result.error) return res.status(success).json(result)
      code = result.error
    } catch (error) {
      code = failureCode(error)
    }
    const [status, message] = messages[code] || messages.INTERNAL
    res.status(status).json({ error: { code, message } })
  }
}

function syncHandlers(config, sync) {
  return {
    start: respond(req => {
      const range = parseRange(req.body)
      return range ? sync.start(range) : { error: 'INVALID_INPUT' }
    }, 202),
    current: respond(sync.current, 200),
    paused: async (_req, res) => res.json(await paused(config)),
    resume: respond(req => {
      const { runId } = req.params
      return /^run_[a-zA-Z0-9_-]{1,80}$/.test(runId) ? sync.start(null, runId) : { error: 'INVALID_INPUT' }
    }, 202),
  }
}

module.exports = { syncHandlers }
