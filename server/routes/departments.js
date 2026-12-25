const { Router } = require('express')
const { validId } = require('../middleware/api')
const { listDepartments, saveDepartment } = require('../controllers/departments')

const router = Router()
router.param('id', validId)
router.get('/departments', async (req, res) => res.json(await listDepartments()))
router.post('/departments', async (req, res) => res.status(201).json(await saveDepartment(req.body)))
router.patch('/departments/:id', async (req, res) => res.json(await saveDepartment(req.body, req.params.id)))

module.exports = router
