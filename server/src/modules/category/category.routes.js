import express from 'express'
import { validId } from '../../middlewares/api.js'
import { validateBody, validateQuery } from '../../middlewares/validate.js'
import { categoryController } from './category.controller.js'
import { categoryEdit } from './category.validator.js'
import { categoryQuery } from './category-query.validator.js'

const { Router } = express

export default function categoryRoutes(config) {
  const router = Router()
  const { list, correct } = categoryController(config)
  router.param('id', validId)
  router.get('/categorized', validateQuery(categoryQuery), list)
  router.patch('/emails/:id/category', validateBody(categoryEdit), correct)
  return router
}
