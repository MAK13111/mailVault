import express from 'express'
import { validId } from '../../middlewares/api.js'
import { mailController } from './mail.controller.js'

const { Router } = express

export default function mailRoutes(config, attachmentRecords) {
  const router = Router()
  const { list, detail } = mailController(config, attachmentRecords)
  router.param('id', validId)
  router.get('/emails', list)
  router.get('/emails/:id', detail)
  return router
}
