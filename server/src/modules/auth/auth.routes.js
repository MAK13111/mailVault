import { Router } from 'express'
import { z } from 'zod'
import { fail, sendError } from '../../middlewares/api.js'
import { validateBody } from '../../middlewares/validate.js'
import { register, verify, createSession, currentOwner, endSession, accountStatus } from './auth.service.js'

const cookieName = 'mailvault_session'
const credentials = z.object({
  email: z.string().trim().max(254).email().toLowerCase(),
  password: z.string().min(1).max(128),
})

function sessionToken(req) {
  const match = /(?:^|;\s*)mailvault_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '')
  return match?.[1]
}

export function sameOrigin(origin) {
  return (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('Origin') !== origin) {
      return sendError(res, 'ORIGIN_DENIED')
    }
    next()
  }
}

export async function requireSession(req, res, next) {
  if (!await currentOwner(sessionToken(req))) return sendError(res, 'AUTH_REQUIRED')
  next()
}

export default function authRoutes(origin) {
  const router = Router()
  const frontend = new URL(origin)
  const secure = frontend.protocol === 'https:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(frontend.hostname)
  const cookie = { httpOnly: true, secure, sameSite: secure ? 'none' : 'lax', path: '/api' }
  let windowEnds = 0
  let attempts = 0
  let busy = false

  function authenticate(action, status) {
    return async (req, res) => {
      if (Date.now() >= windowEnds) {
        windowEnds = Date.now() + 60000
        attempts = 0
      }
      if (busy || attempts >= 10) throw fail('AUTH_RATE_LIMIT')
      attempts++
      busy = true
      try {
        const owner = await action(req.validated.body)
        const token = await createSession(owner._id)
        await endSession(sessionToken(req))
        res.cookie(cookieName, token, cookie)
          .status(status).json({ user: { email: owner.email } })
      } finally {
        busy = false
      }
    }
  }

  router.get('/status', async (req, res) => res.json(await accountStatus(sessionToken(req))))
  router.post('/register', validateBody(credentials.extend({ password: z.string().min(12).max(128) }),
    'Enter a valid email and a password of at least 12 characters'), authenticate(register, 201))
  router.post('/login', validateBody(credentials, 'Enter your email and password'), authenticate(verify, 200))
  router.post('/logout', async (req, res) => {
    await endSession(sessionToken(req))
    res.clearCookie(cookieName, cookie).json({ user: null })
  })
  return router
}
