import { fail } from './api.js'

function validate(schema, source, message) {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source])
    if (!result.success) return next(fail('INVALID_INPUT', message))
    req.validated = { ...req.validated, [source]: result.data }
    next()
  }
}

export const validateBody = (schema, message) => validate(schema, 'body', message)
export const validateParams = (schema, message) => validate(schema, 'params', message)
