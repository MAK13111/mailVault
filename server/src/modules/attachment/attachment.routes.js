const { Router } = require('express')
const { validId } = require('../../../middleware/api')
const { attachmentController } = require('./attachment.controller')

module.exports = function attachmentRoutes(config) {
  const router = Router()
  const { list, detail, file } = attachmentController(config)
  router.param('id', validId)
  router.get('/attachments', list)
  router.get('/attachments/:id', detail)
  router.get('/files/:fileId', file)
  return router
}
