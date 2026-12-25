const { Router } = require('express')
const { fail, validId } = require('../middleware/api')
const { createResumeQueue } = require('../utils/resumeQueue')
const analysis = require('../controllers/analysis')

module.exports = function analysisRoutes(config) {
  const router = Router()
  const queue = config.aiQueue || createResumeQueue(config)
  router.param('id', validId)
  router.get('/categorized', async (req, res) => res.json(await analysis.categorized(config, req.query)))
  router.post('/candidates/rank', async (req, res) => res.json(await analysis.rankCandidates(config, req.body)))
  router.get('/candidates', async (req, res) => res.json(await analysis.candidates(config, req.query)))
  router.patch('/emails/:id/category', async (req, res) => res.json(await analysis.correctCategory(queue, req.params.id, req.body)))
  router.patch('/candidates/:id', async (req, res) => res.json(await analysis.editCandidate(config, req.params.id, req.body)))
  router.get('/ai/status', async (req, res) => res.json(await analysis.aiStatus(config)))
  router.post('/ai/score-resumes', async (_req, res) => res.status(202).json(await queue.scorePreviousTwoMonths()))
  router.post('/ai/retry', async (req, res) => {
    if (req.body !== undefined &&
        (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length)) {
      throw fail('INVALID_INPUT')
    }
    res.status(202).json({ retried: await queue.retryFailed() })
  })
  return router
}
