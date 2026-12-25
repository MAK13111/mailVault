import express from 'express'
import cors from 'cors'
import syncRoutes from './modules/sync/sync.routes.js'
import dashboardRoutes from './modules/dashboard/dashboard.routes.js'
import { handleError, sendError } from './middlewares/api.js'
import { syncController } from './modules/sync/sync.service.js'
import statusRoutes from './modules/status/status.routes.js'
import departmentRoutes from './modules/department/department.routes.js'
import resumeRoutes from './modules/resume/resume.routes.js'
import categoryRoutes from './modules/category/category.routes.js'
import candidateRoutes from './modules/candidate/candidate.routes.js'
import mailRoutes from './modules/mail/mail.routes.js'
import attachmentRoutes from './modules/attachment/attachment.routes.js'
import { mailAttachmentRecords } from './modules/attachment/attachment.service.js'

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
  app.use('/api', mailRoutes(config, mailAttachmentRecords))
  app.use('/api', attachmentRoutes(config, services, sync.exclusive))
  app.use('/api', dashboardRoutes(config))
  app.use('/api', (req, res) => sendError(res, 'NOT_FOUND'))
  app.use(handleError)
  return app
}
export { createApp }
