const { Router } = require('express')
const { dashboardController } = require('./dashboard.controller')

module.exports = function dashboardRoutes(config) {
  const router = Router()
  router.get('/stats', dashboardController(config))
  return router
}
