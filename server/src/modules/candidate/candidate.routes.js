const { Router } = require('express')
const { validId } = require('../../../middleware/api')
const { candidateController } = require('./candidate.controller')

module.exports = function candidateRoutes(config) {
  const router = Router()
  const { list, edit, rank } = candidateController(config)
  router.param('id', validId)
  router.post('/candidates/rank', rank)
  router.get('/candidates', list)
  router.patch('/candidates/:id', edit)
  return router
}
