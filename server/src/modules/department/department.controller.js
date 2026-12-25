const { listDepartments, saveDepartment } = require('./department.service')

async function list(_req, res) {
  res.json(await listDepartments())
}

async function create(req, res) {
  res.status(201).json(await saveDepartment(req.validated.body))
}

async function update(req, res) {
  res.json(await saveDepartment(req.validated.body, req.params.id))
}

module.exports = { list, create, update }
