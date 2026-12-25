const MailAccount = require('../mailbox/mail-account.model')
const AiRequest = require('../brainer/ai-request.model')
const { accountId } = require('../mailbox/mailbox.service')
const { mailStats } = require('../category/category.service')
const { previousCalendarMonth } = require('../../../utils/dates')

const day = 86400000

async function scoringRun(account) {
  if (!account) return null
  const row = await MailAccount.findById(account).select('resumeScoring').lean()
  return row?.resumeScoring ?? null
}

function statusScope(config, now, run) {
  if (run) return { receivedAt: { $gte: run.from, $lt: run.until }, $or: [
    { processingStatus: 'done' }, { processingStatus: 'failed', failureStage: 'attachment' },
  ] }
  return config.resumeOnly ? { receivedAt: previousCalendarMonth(now) } : null
}

async function aiStatus(config, statuses, now = config.now?.() ?? new Date(), run) {
  const account = statuses ? null : await accountId(config)
  if (run === undefined) run = await scoringRun(account)
  const rows = statuses ?? (await mailStats(account, null, statusScope(config, now, run))).statuses
  const progress = { pending: 0, done: 0, failed: 0 }
  for (const row of rows) if (Object.hasOwn(progress, row._id)) progress[row._id] = row.count
  const start = Math.floor(+now / day) * day
  const usedToday = await AiRequest.countDocuments({ createdAt: { $gte: new Date(start), $lt: new Date(start + day) } })
  const dailyLimit = config.aiDailyLimit ?? 1000
  const reason = config.brainer?.pauseReason()
  const pauseReason = !config.aiEnabled ? 'AI_DISABLED' : config.aiHold || (usedToday >= dailyLimit ? 'DAILY_LIMIT' : reason ?? null)
  return { enabled: Boolean(config.aiEnabled), ...progress, usedToday, dailyLimit, pauseReason, ...(run && { scoreRun: run }) }
}

module.exports = { aiStatus, scoringRun, statusScope }
