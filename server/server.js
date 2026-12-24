const path = require('node:path')
const { once } = require('node:events')
const express = require('express')
const cors = require('cors')
const mongoose = require('mongoose')
const { readConfig } = require('./config/env')
const { connectDatabase } = require('./config/connection.db')

const { startAiRetention } = require('./utils/aiRetention')
const { createQueue } = require('./utils/extractionQueue')
const { prepareStorage } = require('./utils/storage')
const syncRoutes = require('./routes/sync')
const libraryRoutes = require('./routes/library')
const { handleError, sendError } = require('./middleware/api')
const { recoverRuns, syncController } = require('./controllers/sync')
const statusRoutes = require('./routes/status')

function createApp(origin, config, services) {
  const app = express()
  app.disable('x-powered-by')
  app.use(cors({ origin: [origin] }))
  const sync = syncController(config, services)
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  app.use(express.json())
  app.use('/api', statusRoutes(config, services))
  app.use('/api/sync', syncRoutes(sync))
  app.use('/api', libraryRoutes(config, services, sync))
  app.use('/api', (req, res) => sendError(res, 'NOT_FOUND'))
  app.use(handleError)
  return app
}

async function start() {
  require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true })
  const config = readConfig(process.env)
  await connectDatabase(config.mongoUri)
  await recoverRuns()
  await prepareStorage(config.storagePath)
  config.queue = createQueue(config)
  await config.queue.recover()
  mongoose.connection.on('reconnected', () => {
    config.queue.recover().catch(() => console.error('Unable to restore extraction queue'))
  })
  const stopRetention = await startAiRetention()
  const server = createApp(config.origin, config).listen(config.port, '127.0.0.1')
  await once(server, 'listening')
  console.log('Listening on 127.0.0.1:' + config.port)
  const stop = () => {
    stopRetention()
    server.close(async () => {
      await config.queue.stop()
      await mongoose.disconnect()
    })
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}

if (require.main === module) {
  start().catch(async error => {
    console.error(error.message === 'DB_UNAVAILABLE' ? 'DB_UNAVAILABLE' : 'Startup failed. Check environment settings and port.')
    process.exitCode = 1
    await mongoose.disconnect()
  })
}

module.exports = { createApp }

