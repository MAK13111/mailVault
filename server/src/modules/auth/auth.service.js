import { Buffer } from 'node:buffer'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { fail } from '../../middlewares/api.js'
import Owner from './owner.model.js'
import Session from './session.model.js'

const derive = promisify(scrypt)
const ownerFilter = { slot: 'owner' }
const dummySalt = randomBytes(16).toString('hex')
const sessionDuration = 7 * 24 * 60 * 60 * 1000
const digest = token => createHash('sha256').update(token).digest('hex')

function passwordHash(password, salt) {
  return derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 })
}

async function register({ email, password }) {
  if (await Owner.exists(ownerFilter)) throw fail('ACCOUNT_EXISTS')
  const salt = randomBytes(16).toString('hex')
  const hash = await passwordHash(password, salt)
  await Owner.init()
  try {
    return await Owner.create({ ...ownerFilter, email, salt, passwordHash: hash.toString('hex') })
  } catch (error) {
    if (error.code === 11000) throw fail('ACCOUNT_EXISTS')
    throw error
  }
}

async function verify({ email, password }) {
  const owner = await Owner.findOne(ownerFilter).select('+salt +passwordHash').lean()
  const actual = await passwordHash(password, owner?.salt ?? dummySalt)
  const expected = owner ? Buffer.from(owner.passwordHash, 'hex') : Buffer.alloc(64)
  const matches = timingSafeEqual(actual, expected)
  if (!matches || !owner || owner.email !== email) throw fail('INVALID_CREDENTIALS')
  return owner
}

async function createSession(ownerId) {
  const token = randomBytes(32).toString('base64url')
  await Session.create({ _id: digest(token), ownerId, expiresAt: new Date(Date.now() + sessionDuration) })
  return token
}

async function currentOwner(token) {
  if (!token) return null
  const session = await Session.findOne({ _id: digest(token), expiresAt: { $gt: new Date() } })
    .select('ownerId').populate('ownerId', 'email').lean()
  return session?.ownerId ?? null
}

async function endSession(token) {
  if (token) await Session.deleteOne({ _id: digest(token) })
}

async function accountStatus(token) {
  const owner = await currentOwner(token)
  return {
    accountExists: Boolean(owner || await Owner.exists(ownerFilter)),
    user: owner ? { email: owner.email } : null,
  }
}

export { register, verify, createSession, currentOwner, endSession, accountStatus }
