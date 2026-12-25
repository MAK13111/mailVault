import express from 'express'
import { validateBody, validateParams } from '../../middlewares/validate.js'
import { syncHandlers } from './sync.controller.js'
import { invalidSyncInput, syncRange, syncRun } from './sync.validator.js'

const { Router } = express

export default function syncRoutes(config, sync) {
  const router = Router()
  const handlers = syncHandlers(config, sync)
  router.post('/', validateBody(syncRange, invalidSyncInput), handlers.start)
  router.get('/current', handlers.current)
  router.get('/paused', handlers.paused)
  router.post('/:runId/resume', validateParams(syncRun, invalidSyncInput), handlers.resume)
  return router
}
