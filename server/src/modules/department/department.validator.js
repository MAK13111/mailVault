import { z } from 'zod'
import { fail } from '../../middlewares/api.js'

const name = z.string().trim().min(1)
const optionalFields = {
  description: z.string().trim().optional(),
  requiredSkills: z.array(z.string().trim().min(1)).optional(),
  isActive: z.boolean().optional(),
}
const createDepartment = z.strictObject({ name, ...optionalFields })
const updateDepartment = z.strictObject({ name: name.optional(), ...optionalFields })
  .refine(body => Object.keys(body).length > 0)

function validationError(body, issues) {
  if (!body || !Object.keys(body).length || issues.some(issue => issue.code === 'unrecognized_keys')) {
    return fail('INVALID_INPUT')
  }
  const field = issues[0]?.path[0]
  if (field === 'name') return fail('INVALID_INPUT', 'A department name is required')
  if (field === 'requiredSkills') return fail('INVALID_INPUT', 'Required skills must be a list of non-empty names')
  return fail('INVALID_INPUT')
}

function validateDepartment(req, _res, next) {
  const schema = req.params.id ? updateDepartment : createDepartment
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return next(validationError(req.body, parsed.error.issues))
  const fields = { ...parsed.data, updatedAt: new Date() }
  if (fields.requiredSkills) {
    const skills = new Map()
    for (const skill of fields.requiredSkills) {
      if (!skills.has(skill.toLowerCase())) skills.set(skill.toLowerCase(), skill)
    }
    fields.requiredSkills = [...skills.values()]
  }
  req.validated = { body: fields }
  next()
}

export { validateDepartment }
