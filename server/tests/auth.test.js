import assert from 'node:assert/strict'
import test from 'node:test'
import mongoose from 'mongoose'
import mongoMemoryServer from 'mongodb-memory-server-core'
import request from 'supertest'
import { createApp } from '../src/app.js'
import Owner from '../src/modules/auth/owner.model.js'
import Session from '../src/modules/auth/session.model.js'

test('bootstraps a single owner and protects archive reads, downloads and writes', async t => {
  const db = await mongoMemoryServer.MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => { await mongoose.disconnect(); await db.stop() })
  await mongoose.connect(db.getUri())
  const origin = 'http://127.0.0.1:5173'
  const app = createApp(origin)
  const anon = request(app)
  const first = request.agent(app)
  const second = request.agent(createApp(origin))
  const email = 'owner@example.test'
  const password = 'Synthetic fixture passphrase'
  const post = (agent, path, body = {}) => agent.post('/api/auth/' + path).set('Origin', origin).send(body)

  await anon.get('/api/auth/status').expect(200, { accountExists: false, user: null })
  await anon.get('/api/departments').expect(401)
  await anon.get('/api/files/private').expect(401)
  await anon.post('/api/sync').set('Origin', origin).send({ from: null, to: null }).expect(401)
  await anon.post('/api/auth/register').set('Origin', 'https://other.example').send({ email, password }).expect(403)
  await post(anon, 'register', { email, password: 'short' }).expect(400)
  await post(anon, 'login', { email, password }).expect(401)

  const results = await Promise.all([first, second].map(agent => post(agent, 'register', { email, password })))
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409])
  const winner = results[0].status === 201 ? first : second
  const created = results.find(result => result.status === 201)
  assert.deepEqual(created.body, { user: { email } })
  const sessionCookie = created.headers['set-cookie'][0]
  assert.match(sessionCookie, /HttpOnly/)
  assert.match(sessionCookie, /SameSite=Lax/)
  assert.doesNotMatch(sessionCookie, /Max-Age|Expires/)
  assert.equal(created.headers['access-control-allow-origin'], origin)
  assert.equal(created.headers['access-control-allow-credentials'], 'true')
  assert.equal(await Owner.countDocuments(), 1)
  const owner = await Owner.findOne().select('+passwordHash').lean()
  assert.equal(owner.passwordHash.length, 128)
  assert.notEqual(owner.passwordHash, password)
  const session = await Session.findOne().lean()
  assert.ok(!sessionCookie.includes(session._id))

  await anon.get('/api/auth/status').expect(200, { accountExists: true, user: null })
  await winner.get('/api/auth/status').expect(200, { accountExists: true, user: { email } })
  await winner.get('/api/departments').expect(200)
  await winner.post('/api/departments').set('Origin', 'https://other.example').send({ name: 'Denied' }).expect(403)
  await post(winner, 'logout').expect(200, { user: null })
  await anon.get('/api/departments').set('Cookie', sessionCookie.split(';')[0]).expect(401)
  await post(winner, 'login', { email, password: 'wrong' }).expect(401)
  await post(winner, 'login', { email: email.toUpperCase(), password }).expect(200, { user: { email } })
  await winner.get('/api/departments').expect(200)
  await Session.updateMany({}, { expiresAt: new Date(0) })
  await winner.get('/api/departments').expect(401)
})
