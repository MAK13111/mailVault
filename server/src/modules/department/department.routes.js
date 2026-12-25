const { Router } = require('express')
const { validId } = require('../../../middleware/api')
const { list, create, update } = require('./department.controller')
const { validateDepartment } = require('./department.validator')

const router = Router()
router.param('id', validId)
router.get('/departments', list)
router.post('/departments', validateDepartment, create)
router.patch('/departments/:id', validateDepartment, update)

module.exports = router
