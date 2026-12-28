import { createHash } from 'node:crypto'
import { setInterval, clearInterval } from 'node:timers'
import { setTimeout as sleep } from 'node:timers/promises'
import AiRequest from './ai-request.model.js'
import { RESUME_PROMPT, RESUME_VERSION, RANK_PROMPT, RANK_VERSION, REANALYSIS_GUIDANCE } from './prompts.js'
import { resumeInput } from './mask.js'
import { parseResume, parseRanking } from './resume-output.js'
import { isFreeModel, selectModels } from './select-model.js'
import { createNetworkRetry, createOpenRouter, failure } from './openrouter.js'

const tasks = new Map([
  ['analyze_resume_document', { prompt: RESUME_PROMPT, version: RESUME_VERSION, input: resumeInput, parse: parseResume }],
  ['rank_resumes', { prompt: RANK_PROMPT, version: RANK_VERSION, input: context => context, parse: parseRanking }],
])

function readOutput(task, raw, input) {
  try { return task.parse(raw, input) } catch { return null }
}

const refreshInterval = 6 * 60 * 60 * 1000
const cooldown = 10 * 60 * 1000
const spacing = 3000
const day = 24 * 60 * 60 * 1000

function utcDay(time) {
  const start = Math.floor(time / day) * day
  return { $gte: new Date(start), $lt: new Date(start + day) }
}

function createBrainer(config, {
  fetcher = fetch, requests = AiRequest,
  now = Date.now, wait = sleep, schedule = setInterval, cancel = clearInterval,
} = {}) {
  const router = createOpenRouter(config.openRouterApiKey, fetcher, wait)
  const cooling = new Map()
  let models = []
  let timer
  let refreshing
  let paused = !config.aiEnabled ? 'AI_DISABLED' : config.openRouterApiKey ? 'NO_FREE_MODEL' : 'INVALID_API_KEY'
  let serial = Promise.resolve()
  let lastCall = -Infinity
  let dailyPauseUntil = 0

  const currentModels = () => models.filter(row => isFreeModel(row, now()))
  const readyModels = () => currentModels().filter(row => (cooling.get(row.id) || 0) <= now())

  function refresh() {
    if (!config.aiEnabled || !config.openRouterApiKey) return Promise.resolve()
    if (!refreshing) refreshing = selectModels(router, now()).then(result => {
      models = result
      paused = models.length ? null : 'NO_FREE_MODEL'
    }).catch(error => {
      if (error.code === 'INVALID_API_KEY') paused = error.code
      else if (paused !== 'INVALID_API_KEY' && !currentModels().length) paused = 'NO_FREE_MODEL'
    }).finally(() => { refreshing = null })
    return refreshing
  }

  function start() {
    if (!config.aiEnabled || !config.openRouterApiKey) return Promise.resolve()
    if (!timer) {
      timer = schedule(refresh, refreshInterval)
      timer.unref?.()
    }
    return Promise.all([refresh(), restoreCooldowns()])
  }

  async function restoreCooldowns() {
    const cutoff = now() - cooldown - 180000
    const recent = await requests.find({ status: 'rate_limited', createdAt: { $gte: new Date(cutoff) } })
      .select('modelId createdAt latencyMs').lean()
    for (const row of recent) {
      const expiry = +row.createdAt + (row.latencyMs || 0) + cooldown
      if (expiry > now()) cooling.set(row.modelId, Math.max(expiry, cooling.get(row.modelId) || 0))
    }
  }

  function stop() {
    if (timer) cancel(timer)
    timer = undefined
  }

  function pauseReason() {
    if (dailyPauseUntil > now()) return 'DAILY_LIMIT'
    if (paused) return paused
    if (!currentModels().length) return 'NO_FREE_MODEL'
    if (!readyModels().length) return 'RATE_LIMITED'
    return null
  }

  async function dailyLimitReached() {
    const createdAt = utcDay(now())
    const marker = await requests.findOne({ AI_LIMIT_EXCEED: true, createdAt }).select('_id').lean()
    if (marker) dailyPauseUntil = +createdAt.$lt
    return dailyPauseUntil > now()
  }

  async function reserve(request) {
    const latest = await requests.findOne({}).sort({ createdAt: -1 }).select('createdAt').lean()
    const remaining = Math.max(latest ? +latest.createdAt : -Infinity, lastCall) + spacing - now()
    if (remaining > 0) await wait(remaining)
    const requestedAt = new Date(now())
    const createdAt = utcDay(requestedAt)
    const used = await requests.countDocuments({ createdAt })
    if (used >= config.aiDailyLimit) {
      const lastToday = await requests.findOne({ createdAt }).sort({ createdAt: -1 }).select('_id').lean()
      if (lastToday) await requests.updateOne({ _id: lastToday._id }, { $set: { AI_LIMIT_EXCEED: true } })
      dailyPauseUntil = +createdAt.$lt
      throw failure('DAILY_LIMIT')
    }
    if (paused === 'INVALID_API_KEY') throw failure(paused)
    return requests.create({ ...request, status: 'error', errorCode: 'INTERRUPTED',
      AI_LIMIT_EXCEED: used + 1 === config.aiDailyLimit, createdAt: requestedAt })
  }

  async function attempt(model, input, request, task) {
    const log = await reserve({ ...request, modelId: model.id })
    const before = lastCall = now()
    let response
    let output
    let errorCode
    try {
      response = await router.complete(model, task.prompt, input, now(), 180000)
      output = !response.truncated && readOutput(task, response.rawResponse, input)
      if (!output) errorCode = 'INVALID_OUTPUT'
    } catch (error) {
      errorCode = error.code || 'PROVIDER_ERROR'
    }
    if (errorCode === 'RATE_LIMITED') cooling.set(model.id, now() + cooldown)
    if (errorCode === 'INVALID_API_KEY') paused = errorCode
    const metadata = response ? {
      rawResponse: response.rawResponse, providerName: response.providerName,
      inputTokens: response.inputTokens, outputTokens: response.outputTokens,
    } : {}
    const status = output ? 'success' : errorCode === 'INVALID_OUTPUT' ? 'invalid_output' :
      errorCode === 'RATE_LIMITED' ? 'rate_limited' : 'error'
    await requests.updateOne({ _id: log._id }, {
      $set: { ...metadata, status, ...(output && { output }), ...(errorCode && { errorCode }), latencyMs: now() - before },
      ...(!errorCode && { $unset: { errorCode: '' } }),
    })
    if (errorCode === 'NETWORK_ERROR') throw failure(errorCode)
    if (output) return { output, modelId: model.id, requestId: String(log._id) }
    return { errorCode }
  }

  async function analyze({ task, emailId, accountId, fileId, reanalysisId, context = {} }) {
    if (!config.aiEnabled) throw failure('AI_DISABLED')
    const base = tasks.get(task)
    if (!base) throw failure('INVALID_TASK')
    const spec = reanalysisId && task === 'analyze_resume_document'
      ? { ...base, prompt: base.prompt + ' ' + REANALYSIS_GUIDANCE } : base
    const input = spec.input(context)
    const promptVersion = spec.version
    const document = task === 'analyze_resume_document' ? { accountId, fileId } : {}
    if (task === 'analyze_resume_document' && (!accountId || !fileId || !emailId)) throw failure('ATTACHMENT_REQUIRED')
    if (await dailyLimitReached()) throw failure('DAILY_LIMIT')
    const inputHash = createHash('sha256').update(JSON.stringify({ task, input, ...document, reanalysisId })).digest('hex')
    const cached = await requests.findOne({ task, inputHash, promptVersion, status: 'success' }).lean()
    if (cached && (readOutput(spec, JSON.stringify(cached.output), input))) {
      return { output: cached.output, modelId: cached.modelId, requestId: String(cached._id) }
    }
    if (refreshing) await refreshing
    const reason = pauseReason()
    if (reason) throw failure(reason)
    const retry = createNetworkRetry(wait)
    let invalid = 0
    let attemptNumber = 0
    for (const model of readyModels().slice(0, 3)) {
      const result = await retry(() => attempt(model, input, {
        task, emailId, ...document, inputHash, promptVersion, attempt: ++attemptNumber,
      }, spec))
      if (result.output) return result
      if (result.errorCode === 'INVALID_API_KEY') throw failure(result.errorCode)
      if (result.errorCode === 'INVALID_OUTPUT') invalid++
    }
    throw failure(invalid === 3 ? 'INVALID_OUTPUT' : pauseReason() || 'RETRY_LATER')
  }

  function run(request) {
    const result = serial.then(() => analyze(request))
    serial = result.catch(() => {})
    return result
  }

  return { start, stop, refresh, run, pauseReason, dailyLimitReached }
}
export { createBrainer }
