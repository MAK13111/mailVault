const { Router } = require('express')
const { validId, sendError } = require('../middleware/api')
const dashboard = require('../controllers/dashboard')
const library = require('../controllers/library')
const { retry } = require('../controllers/retry')

module.exports = function libraryRoutes(config, services, sync) {
  const router = Router()
  router.param('id', validId)
  router.get('/stats', async (req, res) => res.json(await dashboard.stats(config)))
  router.get('/sync/paused', async (req, res) => res.json(await dashboard.paused(config)))
  router.get('/emails', async (req, res) => res.json(await library.emails(config, req.query)))
  router.get('/emails/:id', async (req, res) => res.json(await library.email(config, req.params.id)))
  router.get('/attachments', async (req, res) => res.json(await library.attachments(config, req.query)))
  router.get('/attachments/:id', async (req, res) => res.json(await library.attachment(config, req.params.id)))
  router.get('/files/:fileId', (req, res) => library.rawFile(config, req.params.fileId, res))
  router.post('/attachments/:id/retry', async (req, res) => {
    const result = await sync.exclusive(() => retry(config, services, req.params.id))
    if (result.error) return sendError(res, result.error)
    res.status(202).json(result)
  })
  return router
}
