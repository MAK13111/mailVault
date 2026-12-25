const { Router } = require('express')
const { resumeController } = require('./resume.controller')

module.exports = function resumeRoutes(config) {
  const router = Router()
  const { status, score, retry } = resumeController(config)
  router.get('/ai/status', status)
  router.post('/ai/score-resumes', score)
  router.post('/ai/retry', retry)
  return router
}
