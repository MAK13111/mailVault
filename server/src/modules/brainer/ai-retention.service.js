import { setInterval, clearInterval } from 'node:timers'
import AiRequest from './ai-request.model.js'

const day = 24 * 60 * 60 * 1000

function purgeRawResponses(now = new Date()) {
  return AiRequest.updateMany({
    createdAt: { $lt: new Date(+now - 30 * day) },
    rawResponse: { $exists: true },
  }, { $unset: { rawResponse: '' } })
}

async function startAiRetention() {
  async function purge() {
    try {
      await purgeRawResponses()
    } catch {
      console.error('Could not remove expired AI raw responses.')
    }
  }

  await purge()
  const timer = setInterval(purge, day)
  timer.unref()
  return () => clearInterval(timer)
}
export { purgeRawResponses, startAiRetention }
