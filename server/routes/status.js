const { Router } = require('express')
const { statusHandler } = require('../controllers/status')

module.exports = function statusRoutes(config, services) {
  const router = Router()
  router.get('/status', statusHandler(config, services))
  return router
}
