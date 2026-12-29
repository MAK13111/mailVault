import { createResumeQueue } from './resume-queue.service.js'
import { aiStatus } from './resume.service.js'
import { reanalysisStatus } from './resume-reanalysis.service.js'
import { resumeScoringStatus } from './resume-scoring.service.js'
import { fail } from '../../middlewares/api.js'

function resumeController(config) {
  const queue = config.archiveMailboxes ? null : config.aiQueue || createResumeQueue(config)
  const mailboxes = config.archiveMailboxes?.map(({ config: mailbox }) => ({
    config: mailbox,
    email: mailbox.mailUser,
    queue: mailbox.aiQueue || createResumeQueue(mailbox),
  }))

  async function start(method) {
    if (!mailboxes) return queue[method]()
    const results = await Promise.allSettled(mailboxes.map(async mailbox => mailbox.queue[method]()))
    const jobs = []
    const failures = []
    for (const [index, result] of results.entries()) {
      const { email } = mailboxes[index]
      if (result.status === 'fulfilled') jobs.push({ email, job: result.value })
      else {
        const error = result.reason
        const message = error?.apiCode === 'NOT_FOUND' ? 'Sync this mailbox first.'
          : error?.apiCode ? error.message : 'Could not queue resume analysis.'
        failures.push({ error, message: `${email} — ${message}` })
      }
    }
    const warning = failures.map(({ message }) => message).join(' ')
    if (!jobs.length) throw fail(failures[0]?.error?.apiCode || 'INTERNAL', warning)
    return { jobs, ...(warning && { warning }) }
  }

  function mailboxQueue() {
    if (!queue) throw fail('INVALID_INPUT', 'Select a mailbox to run resume analysis')
    return queue
  }
  return {
    async status(_req, res) { res.json(await aiStatus(config)) },
    async scoringStatus(_req, res) { res.json(await resumeScoringStatus(config)) },
    async score(_req, res) { res.status(202).json(await start('scorePreviousTwoMonths')) },
    async reanalyze(_req, res) { res.status(202).json(await start('reanalyzeAll')) },
    async reanalysisStatus(_req, res) {
      if (!mailboxes) return res.json(await reanalysisStatus(config))
      const jobs = await Promise.all(mailboxes.map(async mailbox => ({
        email: mailbox.email, ...(await reanalysisStatus(mailbox.config)),
      })))
      res.json({ jobs: jobs.filter(({ job }) => job) })
    },
    async retry(_req, res) {
      res.status(202).json({ retried: await mailboxQueue().retryFailed() })
    },
  }
}
export { resumeController }
