import { failureCode, paused } from './sync.service.js'
import { connectionErrors as errors } from '../../constants/connection-errors.js'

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
    start: respond(req => sync.start(req.validated.body), 202),
    current: respond(sync.current, 200),
    paused: async (_req, res) => res.json(await (sync.paused ? sync.paused() : paused(config))),
    resume: respond(req => sync.start(null, req.validated.params.runId), 202),
  }
}
export { syncHandlers }
