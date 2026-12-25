const express = require('express')
const cors = require('cors')
const syncRoutes = require('./modules/sync/sync.routes')
const dashboardRoutes = require('./modules/dashboard/dashboard.routes')
const { handleError, sendError } = require('../middleware/api')
const { syncController } = require('./modules/sync/sync.service')
const statusRoutes = require('./modules/status/status.routes')
const departmentRoutes = require('./modules/department/department.routes')
const resumeRoutes = require('./modules/resume/resume.routes')
const categoryRoutes = require('./modules/category/category.routes')
const candidateRoutes = require('./modules/candidate/candidate.routes')
const mailRoutes = require('./modules/mail/mail.routes')
const attachmentRoutes = require('./modules/attachment/attachment.routes')

function createApp(origin, config = {}, services) {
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
  app.use('/api', departmentRoutes)
  app.use('/api', resumeRoutes(config))
  app.use('/api', categoryRoutes(config))
  app.use('/api', candidateRoutes(config))
  app.use('/api/sync', syncRoutes(config, sync))
  app.use('/api', mailRoutes(config))
  app.use('/api', attachmentRoutes(config, services, sync.exclusive))
  app.use('/api', dashboardRoutes(config))
  app.use('/api', (req, res) => sendError(res, 'NOT_FOUND'))
  app.use(handleError)
  return app
}

module.exports = { createApp }
