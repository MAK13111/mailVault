const { fail } = require('../../../middleware/api')
const { createResumeQueue } = require('./resume-queue.service')
const { aiStatus } = require('./resume.service')

function resumeController(config) {
  const queue = config.aiQueue || createResumeQueue(config)
  return {
    async status(_req, res) { res.json(await aiStatus(config)) },
    async score(_req, res) { res.status(202).json(await queue.scorePreviousTwoMonths()) },
    async retry(req, res) {
      if (req.body !== undefined &&
          (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length)) {
        throw fail('INVALID_INPUT')
      }
      res.status(202).json({ retried: await queue.retryFailed() })
    },
  }
}

module.exports = { resumeController }
