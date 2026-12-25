const { Router } = require('express')
const { statusHandler } = require('./status.controller')

module.exports = function statusRoutes(config, services) {
  const router = Router()
  router.get('/status', statusHandler(config, services))
  return router
}
