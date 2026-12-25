const { Router } = require('express')
const { validId } = require('../../middlewares/api')
const { categoryController } = require('./category.controller')

module.exports = function categoryRoutes(config) {
  const router = Router()
  const { list, correct } = categoryController(config)
  router.param('id', validId)
  router.get('/categorized', list)
  router.patch('/emails/:id/category', correct)
  return router
}
