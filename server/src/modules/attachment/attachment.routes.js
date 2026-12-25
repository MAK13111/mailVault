const { Router } = require('express')
const { validId } = require('../../../middleware/api')
const { attachmentController } = require('./attachment.controller')

module.exports = function attachmentRoutes(config, services, exclusive) {
  const router = Router()
  const { list, detail, file, retry } = attachmentController(config, services, exclusive)
  router.param('id', validId)
  router.get('/attachments', list)
  router.get('/attachments/:id', detail)
  router.get('/files/:fileId', file)
  router.post('/attachments/:id/retry', retry)
  return router
}
