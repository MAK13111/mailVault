import express from 'express'
import { validId } from '../../middlewares/api.js'
import { attachmentController } from './attachment.controller.js'

const { Router } = express

export default function attachmentRoutes(config, services, exclusive) {
  const router = Router()
  const { list, detail, file, retry } = attachmentController(config, services, exclusive)
  router.param('id', validId)
  router.get('/attachments', list)
  router.get('/attachments/:id', detail)
  router.get('/files/:fileId', file)
  router.post('/attachments/:id/retry', retry)
  return router
}
