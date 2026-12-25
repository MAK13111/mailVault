const Department = require('./department.model')
const { roles } = require('./department.constants')
const { fail } = require('../../../middleware/api')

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

async function saveDepartment(changes, id) {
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
