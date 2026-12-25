const { Department } = require('../models')
const { roles } = require('../utils/department')
const { fail } = require('../middleware/api')

const defaults = [
  ['robotics', ['PLC', 'SCADA', 'robotics', 'ROS', 'Arduino', 'sensors']],
  ['mern', ['MongoDB', 'Express', 'React', 'Node.js', 'JavaScript']],
  ['software', ['programming', 'data structures', 'Git', 'SQL', 'APIs']],
]

async function seedDepartments() {
  if (await Department.exists({})) {
    await Department.bulkWrite(defaults.map(([defaultRole]) => ({
      updateOne: { filter: { name: roles[defaultRole], defaultRole: { $exists: false } }, update: { $set: { defaultRole } } },
    })))
    return
  }
  await Department.bulkWrite(defaults.map(([defaultRole, requiredSkills]) => ({
    updateOne: {
      filter: { name: roles[defaultRole] },
      collation: { locale: 'en', strength: 2 },
      update: { $setOnInsert: { name: roles[defaultRole], defaultRole, requiredSkills } },
      upsert: true,
    },
  })))
}

function fields(body, creating) {
  const allowed = ['name', 'description', 'requiredSkills', 'isActive']
  if (!body || Array.isArray(body) || typeof body !== 'object' || !Object.keys(body).length ||
      Object.keys(body).some(key => !allowed.includes(key))) throw fail('INVALID_INPUT')
  const result = { updatedAt: new Date() }
  if (creating || Object.hasOwn(body, 'name')) {
    if (typeof body.name !== 'string' || !body.name.trim()) throw fail('INVALID_INPUT', 'A department name is required')
    result.name = body.name.trim()
  }
  if (Object.hasOwn(body, 'description')) {
    if (typeof body.description !== 'string') throw fail('INVALID_INPUT')
    result.description = body.description.trim()
  }
  if (Object.hasOwn(body, 'requiredSkills')) {
    if (!Array.isArray(body.requiredSkills) || body.requiredSkills.some(skill => typeof skill !== 'string' || !skill.trim())) {
      throw fail('INVALID_INPUT', 'Required skills must be a list of non-empty names')
    }
    const skills = new Map()
    for (const value of body.requiredSkills) {
      const skill = value.trim()
      if (!skills.has(skill.toLowerCase())) skills.set(skill.toLowerCase(), skill)
    }
    result.requiredSkills = [...skills.values()]
  }
  if (Object.hasOwn(body, 'isActive')) {
    if (typeof body.isActive !== 'boolean') throw fail('INVALID_INPUT')
    result.isActive = body.isActive
  }
  return result
}

function publicDepartment(row) {
  return {
    id: String(row._id), name: row.name, description: row.description,
    requiredSkills: row.requiredSkills, isActive: row.isActive, updatedAt: row.updatedAt,
  }
}

async function listDepartments() {
  const rows = await Department.find().sort({ name: 1 }).lean()
  return { items: rows.map(publicDepartment) }
}

async function saveDepartment(body, id) {
  const changes = fields(body, !id)
  try {
    const row = id
      ? await Department.findByIdAndUpdate(id, changes, { returnDocument: 'after', runValidators: true })
      : await Department.create(changes)
    if (!row) throw fail('NOT_FOUND')
    return publicDepartment(row)
  } catch (error) {
    if (error.code === 11000) throw fail('DEPARTMENT_EXISTS', 'A department with that name already exists')
    throw error
  }
}

module.exports = { seedDepartments, listDepartments, saveDepartment }
