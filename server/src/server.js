const path = require('node:path')
const { once } = require('node:events')
const mongoose = require('mongoose')
const { createApp } = require('./app')
const { readConfig } = require('../config/env')
const { connectDatabase } = require('../config/connection.db')
const { createResumeQueue } = require('./modules/resume/resume-queue.service')
const { refreshLowResumePriorities } = require('./modules/candidate/candidate-priority.service')
const { createBrainer } = require('./modules/brainer/brainer.service')
const { startAiRetention } = require('./modules/brainer/ai-retention.service')
const { createQueue } = require('./modules/attachment/extraction-queue.service')
const { prepareStorage } = require('./modules/attachment/storage.service')
const { recoverRuns } = require('./modules/sync/sync.service')
const { seedDepartments } = require('./modules/department/department.service')

async function start() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true })
  const config = readConfig(process.env)
  await connectDatabase(config.mongoUri)
  await refreshLowResumePriorities()
  await seedDepartments()
  await recoverRuns()
  await prepareStorage(config.storagePath)
  config.queue = createQueue(config)
  await config.queue.recover()
  mongoose.connection.on('reconnected', () => {
    void config.aiQueue?.recover()
    config.queue.recover().catch(() => console.error('Unable to restore extraction queue'))
  })
  const stopRetention = await startAiRetention()
  config.resumeOnly = true
  config.aiHold = config.aiEnabled && !config.aiBackfillApproved ? 'BACKLOG_APPROVAL_REQUIRED' : null
  const queueConfig = { ...config, aiEnabled: config.aiEnabled && !config.aiHold }
  config.brainer = createBrainer(queueConfig)
  config.brainer.start().catch(() => console.error('Unable to restore AI request cooldowns.'))
  config.aiQueue = createResumeQueue({ ...queueConfig, brainer: config.brainer })
  const server = createApp(config.origin, config).listen(config.port, config.host)
  await once(server, 'listening')
  void config.aiQueue.start()
  console.log('Listening on ' + config.host + ':' + config.port)
  const stop = () => {
    stopRetention()
    config.brainer.stop()
    server.close(async () => {
      await config.aiQueue.stop()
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

if (require.main === module) void startServer()

module.exports = { startServer }
