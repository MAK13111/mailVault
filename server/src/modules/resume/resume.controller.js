import { createResumeQueue } from './resume-queue.service.js'
import { aiStatus } from './resume.service.js'

function resumeController(config) {
  const queue = config.aiQueue || createResumeQueue(config)
  return {
    async status(_req, res) { res.json(await aiStatus(config)) },
    async score(_req, res) { res.status(202).json(await queue.scorePreviousTwoMonths()) },
    async retry(_req, res) {
      res.status(202).json({ retried: await queue.retryFailed() })
    },
  }
}
export { resumeController }
