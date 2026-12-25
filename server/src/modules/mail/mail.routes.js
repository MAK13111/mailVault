const { Router } = require('express')
const { validId } = require('../../../middleware/api')
const { mailController } = require('./mail.controller')

module.exports = function mailRoutes(config) {
  const router = Router()
  const { list, detail } = mailController(config)
  router.param('id', validId)
  router.get('/emails', list)
  router.get('/emails/:id', detail)
  return router
}
