const { Router } = require('express')
const { parseRange } = require('../utils/dates')
const { failureCode } = require('../controllers/sync')
const { connectionErrors: errors } = require('../src/constants/connection-errors')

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

module.exports = function syncRoutes(sync) {
  const router = Router()
  router.post('/', respond(req => {
    const range = parseRange(req.body)
    return range ? sync.start(range) : { error: 'INVALID_INPUT' }
  }, 202))
  router.get('/current', respond(sync.current, 200))
  router.post('/:runId/resume', respond(req => {
    const { runId } = req.params
    return /^run_[a-zA-Z0-9_-]{1,80}$/.test(runId) ? sync.start(null, runId) : { error: 'INVALID_INPUT' }
  }, 202))
  return router
}
