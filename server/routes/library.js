const { Router } = require('express')
const dashboard = require('../controllers/dashboard')

module.exports = function libraryRoutes(config) {
  const router = Router()
  router.get('/stats', async (req, res) => res.json(await dashboard.stats(config)))
  return router
}
