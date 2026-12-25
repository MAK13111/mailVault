import express from 'express'
import { statusHandler } from './status.controller.js'

const { Router } = express

export default function statusRoutes(config, services) {
  const router = Router()
  router.get('/status', statusHandler(config, services))
  return router
}
