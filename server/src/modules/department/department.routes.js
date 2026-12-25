import express from 'express'
import { validId } from '../../middlewares/api.js'
import { list, create, update } from './department.controller.js'
import { validateDepartment } from './department.validator.js'

const { Router } = express

const router = Router()
router.param('id', validId)
router.get('/departments', list)
router.post('/departments', validateDepartment, create)
router.patch('/departments/:id', validateDepartment, update)

export default router
