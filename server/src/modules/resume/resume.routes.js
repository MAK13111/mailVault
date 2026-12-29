import express from 'express'
import { resumeController } from './resume.controller.js'
import { validateBody } from '../../middlewares/validate.js'
import { resumeRetry } from './resume.validator.js'

const { Router } = express

export default function resumeRoutes(config) {
  const router = Router()
  const { status, scoringStatus, score, retry, reanalyze, reanalysisStatus } = resumeController(config)
  router.get('/ai/status', status)
  router.get('/ai/score-resumes', scoringStatus)
  router.post('/ai/score-resumes', score)
  router.get('/ai/reanalyze-resumes', reanalysisStatus)
  router.post('/ai/reanalyze-resumes', reanalyze)
  router.post('/ai/retry', validateBody(resumeRetry), retry)
  return router
}
