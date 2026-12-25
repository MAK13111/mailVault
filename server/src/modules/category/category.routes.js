import express from 'express'
import { validId } from '../../middlewares/api.js'
import { categoryController } from './category.controller.js'

const { Router } = express

export default function categoryRoutes(config) {
  const router = Router()
  const { list, correct } = categoryController(config)
  router.param('id', validId)
  router.get('/categorized', list)
  router.patch('/emails/:id/category', correct)
  return router
}
