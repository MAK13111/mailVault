import express from 'express'
import { resumeController } from './resume.controller.js'

const { Router } = express

export default function resumeRoutes(config) {
  const router = Router()
  const { status, score, retry } = resumeController(config)
  router.get('/ai/status', status)
  router.post('/ai/score-resumes', score)
  router.post('/ai/retry', retry)
  return router
}
