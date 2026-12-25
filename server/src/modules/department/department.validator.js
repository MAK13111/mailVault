const { fail } = require('../../../middleware/api')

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

function validateDepartment(req, _res, next) {
  req.validated = { body: fields(req.body, !req.params.id) }
  next()
}

module.exports = { validateDepartment }
