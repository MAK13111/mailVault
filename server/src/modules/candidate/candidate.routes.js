import express from 'express'
import { validId } from '../../middlewares/api.js'
import { validateBody, validateQuery } from '../../middlewares/validate.js'
import { candidateController } from './candidate.controller.js'
import { candidateEdit, candidateRank } from './candidate.validator.js'
import { candidateQuery } from './candidate-query.validator.js'

const { Router } = express

export default function candidateRoutes(config) {
  const router = Router()
  const { list, edit, rank } = candidateController(config)
  router.param('id', validId)
  router.post('/candidates/rank', validateBody(candidateRank), rank)
  router.get('/candidates', validateQuery(candidateQuery), list)
  router.patch('/candidates/:id', validateBody(candidateEdit), edit)
  return router
}
