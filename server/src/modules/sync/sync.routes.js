import express from 'express'
import { syncHandlers } from './sync.controller.js'

const { Router } = express

export default function syncRoutes(config, sync) {
  const router = Router()
  const handlers = syncHandlers(config, sync)
  router.post('/', handlers.start)
  router.get('/current', handlers.current)
  router.get('/paused', handlers.paused)
  router.post('/:runId/resume', handlers.resume)
  return router
}
