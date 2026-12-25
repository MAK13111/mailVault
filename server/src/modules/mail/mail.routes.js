const { Router } = require('express')
const { validId } = require('../../middlewares/api')
const { mailController } = require('./mail.controller')

module.exports = function mailRoutes(config, attachmentRecords) {
  const router = Router()
  const { list, detail } = mailController(config, attachmentRecords)
  router.param('id', validId)
  router.get('/emails', list)
  router.get('/emails/:id', detail)
  return router
}
