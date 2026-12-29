import path from 'node:path'
import { once } from 'node:events'
import mongoose from 'mongoose'
import { createApp } from './app.js'
import { readConfig } from './config/env.js'
import { backfillMailSources, connectDatabase } from './config/db.js'
import { createResumeQueue } from './modules/resume/resume-queue.service.js'
import { backfillResumeEligibility } from './modules/resume/resume-scoring.service.js'
import { refreshLowResumePriorities } from './modules/candidate/candidate-priority.service.js'
import { createBrainer } from './modules/brainer/brainer.service.js'
import { startAiRetention } from './modules/brainer/ai-retention.service.js'
import { createQueue } from './modules/attachment/extraction-queue.service.js'
import { prepareStorage } from './modules/attachment/storage.service.js'
import { recoverRuns } from './modules/sync/sync.service.js'
import { seedDepartments } from './modules/department/department.service.js'
import dotenv from 'dotenv'
import { isEntrypoint } from './utils/entrypoint.js'

async function start() {
  dotenv.config({ path: path.join(import.meta.dirname, '..', '.env'), quiet: true })
  const config = readConfig(process.env)
  await connectDatabase(config.mongoUri)
  await backfillMailSources(config.mailUser)
  await backfillResumeEligibility()
  await refreshLowResumePriorities()
  await seedDepartments()
  await recoverRuns()
  await prepareStorage(config.storagePath)
  config.queue = createQueue(config)
  await config.queue.recover()
  const stopRetention = await startAiRetention()
  config.resumeOnly = true
  config.aiHold = config.aiEnabled && !config.aiBackfillApproved ? 'BACKLOG_APPROVAL_REQUIRED' : null
  const queueConfig = { ...config, aiEnabled: config.aiEnabled && !config.aiHold }
  config.brainer = createBrainer(queueConfig)
  config.brainer.start().catch(() => console.error('Unable to restore AI request cooldowns.'))
  config.aiQueue = createResumeQueue({ ...queueConfig, brainer: config.brainer })
  if (config.secondaryMailbox) {
    config.secondaryMailbox.aiQueue = createResumeQueue({
      ...queueConfig, ...config.secondaryMailbox, brainer: config.brainer,
    })
  }
  const aiQueues = [config.aiQueue, config.secondaryMailbox?.aiQueue].filter(Boolean)
  mongoose.connection.on('reconnected', () => {
    for (const queue of aiQueues) void queue.recover()
    config.queue.recover().catch(() => console.error('Unable to restore extraction queue'))
  })
  const server = createApp(config.origin, config).listen(config.port, config.host)
  await once(server, 'listening')
  for (const queue of aiQueues) void queue.start()
  console.log('Listening on ' + config.host + ':' + config.port)
  const stop = () => {
    stopRetention()
    config.brainer.stop()
    server.close(async () => {
      await Promise.all(aiQueues.map(queue => queue.stop()))
      await config.queue.stop()
      await mongoose.disconnect()
    })
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}

function startServer() {
  return start().catch(async error => {
    console.error(error.message === 'DB_UNAVAILABLE' ? 'DB_UNAVAILABLE' : 'Startup failed. Check environment settings and port.')
    process.exitCode = 1
    await mongoose.disconnect()
  })
}

if (isEntrypoint(import.meta.url)) void startServer()
export { startServer }
