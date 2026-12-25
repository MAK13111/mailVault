import express from 'express'
import { dashboardController } from './dashboard.controller.js'

const { Router } = express

export default function dashboardRoutes(config) {
  const router = Router()
  router.get('/stats', dashboardController(config))
  return router
}
