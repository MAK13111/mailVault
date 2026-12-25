const { Router } = require('express')
const { syncHandlers } = require('./sync.controller')

module.exports = function syncRoutes(config, sync) {
  const router = Router()
  const handlers = syncHandlers(config, sync)
  router.post('/', handlers.start)
  router.get('/current', handlers.current)
  router.get('/paused', handlers.paused)
  router.post('/:runId/resume', handlers.resume)
  return router
}
