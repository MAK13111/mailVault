import express from 'express'
import { validId } from '../../middlewares/api.js'
import { validateQuery } from '../../middlewares/validate.js'
import { mailQuery } from './mail.validator.js'
import { mailController } from './mail.controller.js'

const { Router } = express

export default function mailRoutes(config, attachmentRecords) {
  const router = Router()
  const { list, detail } = mailController(config, attachmentRecords)
  router.param('id', validId)
  router.get('/emails', validateQuery(mailQuery), list)
  router.get('/emails/:id', detail)
  return router
}
