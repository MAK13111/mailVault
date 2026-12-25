import express from 'express'
import { validId } from '../../middlewares/api.js'
import { candidateController } from './candidate.controller.js'

const { Router } = express

export default function candidateRoutes(config) {
  const router = Router()
  const { list, edit, rank } = candidateController(config)
  router.param('id', validId)
  router.post('/candidates/rank', rank)
  router.get('/candidates', list)
  router.patch('/candidates/:id', edit)
  return router
}
