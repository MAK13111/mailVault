const { Router } = require('express')
const { dashboardController } = require('./dashboard.controller')

module.exports = function dashboardRoutes(config, analysisStats) {
  const router = Router()
  router.get('/stats', dashboardController(config, analysisStats))
  return router
}
