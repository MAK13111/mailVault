const { Router } = require('express')
const { validId, sendError } = require('../middleware/api')
const dashboard = require('../controllers/dashboard')
const { retry } = require('../controllers/retry')

module.exports = function libraryRoutes(config, services, sync) {
  const router = Router()
  router.param('id', validId)
  router.get('/stats', async (req, res) => res.json(await dashboard.stats(config)))
  router.get('/sync/paused', async (req, res) => res.json(await dashboard.paused(config)))
  router.post('/attachments/:id/retry', async (req, res) => {
    const result = await sync.exclusive(() => retry(config, services, req.params.id))
    if (result.error) return sendError(res, result.error)
    res.status(202).json(result)
  })
  return router
}
