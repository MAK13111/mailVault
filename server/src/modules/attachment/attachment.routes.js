import express from 'express'
import { pageOf, validId } from '../../middlewares/api.js'
import { validateParams, validateQuery } from '../../middlewares/validate.js'
import { attachmentController } from './attachment.controller.js'
import { storedFileParam } from './attachment.validator.js'

const { Router } = express

export default function attachmentRoutes(config, services, exclusive) {
  const router = Router()
  const { list, detail, file, retry, syncMail } = attachmentController(config, services, exclusive)
  router.param('id', validId)
  router.get('/attachments', validateQuery(pageOf), list)
  router.get('/attachments/:id', detail)
  router.get('/files/:fileId', validateParams(storedFileParam, 'Invalid file ID'), file)
  router.post('/attachments/:id/retry', retry)
  router.post('/emails/:id/attachments/sync', syncMail)
  return router
}
