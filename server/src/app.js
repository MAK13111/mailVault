import express from 'express'
import cors from 'cors'
import authRoutes, { requireSession, sameOrigin } from './modules/auth/auth.routes.js'
import syncRoutes from './modules/sync/sync.routes.js'
import dashboardRoutes from './modules/dashboard/dashboard.routes.js'
import { handleError, sendError } from './middlewares/api.js'
import { syncController } from './modules/sync/sync.service.js'
import { combinedSync } from './modules/sync/combined-sync.service.js'
import statusRoutes from './modules/status/status.routes.js'
import departmentRoutes from './modules/department/department.routes.js'
import resumeRoutes from './modules/resume/resume.routes.js'
import categoryRoutes from './modules/category/category.routes.js'
import candidateRoutes from './modules/candidate/candidate.routes.js'
import mailRoutes from './modules/mail/mail.routes.js'
import attachmentRoutes from './modules/attachment/attachment.routes.js'
import { mailAttachmentRecords } from './modules/attachment/attachment.service.js'

function mailboxRoutes(config, services, sync) {
  const router = express.Router()
  router.use(statusRoutes(config, services))
  router.use(resumeRoutes(config))
  router.use(categoryRoutes(config))
  router.use(candidateRoutes(config))
  router.use('/sync', syncRoutes(config, sync))
  router.use(mailRoutes(config, mailAttachmentRecords))
  router.use(attachmentRoutes(config, services, sync.exclusive))
  router.use(dashboardRoutes(config))
  return router
}

function createApp(origin, config = {}, services, authorize = requireSession) {
  const app = express()
  app.disable('x-powered-by')
  app.use(cors({ origin: [origin], credentials: true }))
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  app.use(express.json())
  if (authorize === requireSession) app.use('/api', sameOrigin(origin))
  app.use('/api/auth', authRoutes(origin))
  app.use('/api', authorize)
  app.get('/api/mailboxes', (_req, res) => {
    const items = [{ id: 'primary', email: config.mailUser }]
    if (config.secondaryMailbox) items.push({ id: 'secondary', email: config.secondaryMailbox.mailUser }, { id: 'both', email: 'Both' })
    res.json({ items })
  })
  app.use('/api', departmentRoutes)
  const primary = { id: 'primary', config, sync: syncController(config, services) }
  if (config.secondaryMailbox) {
    const secondConfig = { ...config, ...config.secondaryMailbox }
    const secondary = { id: 'secondary', config: secondConfig, sync: syncController(secondConfig, services) }
    const archiveMailboxes = [primary, secondary]
    app.use('/api/mailboxes/secondary', mailboxRoutes(secondConfig, services, secondary.sync))
    app.use('/api/mailboxes/both', mailboxRoutes({ ...config, mailUser: 'Both mailboxes', archiveMailboxes }, services,
      combinedSync(archiveMailboxes)))
  }
  app.use('/api', mailboxRoutes(config, services, primary.sync))
  app.use('/api', (req, res) => sendError(res, 'NOT_FOUND'))
  app.use(handleError)
  return app
}
export { createApp }
