import mongoose from 'mongoose'
import { z } from 'zod'
import { connectionErrors as errors } from '../constants/connection-errors.js'

const messages = {
  ...errors,
  INVALID_INPUT: [400, 'Invalid request'],
  AUTH_REQUIRED: [401, 'Sign in to continue'],
  INVALID_CREDENTIALS: [401, 'Invalid email or password'],
  ORIGIN_DENIED: [403, 'Request origin is not allowed'],
  ACCOUNT_EXISTS: [409, 'An account already exists. Sign in to continue.'],
  AUTH_RATE_LIMIT: [429, 'Too many attempts. Try again shortly.'],
  AI_PAUSED: [503, 'AI processing is paused or temporarily unavailable'],
  AI_JOB_RUNNING: [409, 'A resume analysis job is already running'],
  DAILY_LIMIT: [429, "Today's quota reached."],
  RANK_LIMIT: [400, 'Too many profiles for one ranking request'],
  NOT_FOUND: [404, 'Record or file not found'],
  DEPARTMENT_EXISTS: [409, 'Department already exists'],
  SYNC_RUNNING: [409, 'A sync is already running'],
  INTERNAL: [500, 'Request failed']
}

function fail(code, message) {
  return Object.assign(new Error(message || messages[code][1]), { apiCode: code })
}

function sendError(res, code, message) {
  if (!Object.hasOwn(messages, code)) code = 'INTERNAL'
  const [status, fallback] = messages[code]
  return res.status(status).json({ error: { code, message: message || fallback } })
}

function handleError(error, req, res, next) {
  if (res.headersSent) return next(error)
  if (error.apiCode) return sendError(res, error.apiCode, error.message)
  if (error instanceof URIError || error.status === 400 || error.status === 413 || error.status === 415) {
    return sendError(res, 'INVALID_INPUT')
  }
  if (['ENOENT', 'ENOTDIR'].includes(error.code)) return sendError(res, 'NOT_FOUND')
  if (error.name?.startsWith('Mongo') || mongoose.connection.readyState !== 1) {
    return sendError(res, 'DB_UNAVAILABLE')
  }
  return sendError(res, 'INTERNAL')
}

const recordId = z.string().regex(/^[a-f0-9]{24}$/i)
const pageInput = z.string().regex(/^[1-9]\d*$/).refine(value => Number.isSafeInteger(Number(value) * 25))

function validId(req, res, next, id) {
  if (!recordId.safeParse(id).success) return sendError(res, 'INVALID_INPUT', 'Invalid record ID')
  next()
}

function pageOf(query, allowed = ['page']) {
  const page = query.page ?? '1'
  if (Object.keys(query).some(key => !allowed.includes(key)) ||
      !pageInput.safeParse(page).success) {
    throw fail('INVALID_INPUT', 'Invalid page or query parameters')
  }
  return Number(page)
}
export { fail, sendError, handleError, validId, pageOf, recordId }
