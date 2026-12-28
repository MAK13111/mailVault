import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'

const origin = 'http://127.0.0.1:5173'
const config = { aiEnabled: false, aiBackfillApproved: false }
const services = {
  isReachable: async () => true,
  databaseAvailable: async () => true,
  verifyLogin: async () => 'connected',
}
const api = request(createApp(origin, config, services))

describe('MailVault API contracts', () => {
  it('keeps the connection status and its response headers', async () => {
    const response = await api.get('/api/status').set('Origin', origin)
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ connectionStatus: 'connected' })
    expect(response.headers['access-control-allow-origin']).toBe(origin)
    expect(response.headers['cache-control']).toBe('no-store')
  })

  it('returns the same error envelope for invalid sync input and unknown API routes', async () => {
    const invalid = await api.post('/api/sync').send({ from: null })
    expect(invalid.status).toBe(400)
    expect(invalid.body).toEqual({ error: { code: 'INVALID_INPUT', message: 'Invalid dates or run ID' } })
    const missing = await api.get('/api/unknown')
    expect(missing.status).toBe(404)
    expect(missing.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Record or file not found' } })
  })

  it('preserves ranking validation and the explicit AI gate', async () => {
    const invalid = await api.post('/api/candidates/rank').send({ role: '   ' })
    expect(invalid.status).toBe(400)
    expect(invalid.body).toEqual({ error: { code: 'INVALID_INPUT', message: 'Invalid request' } })
    const disabled = await api.post('/api/candidates/rank').send({ role: 'Synthetic controls role' })
    expect(disabled.status).toBe(503)
    expect(disabled.body).toEqual({
      error: { code: 'AI_PAUSED', message: 'AI processing is paused or temporarily unavailable' },
    })
  })

  it('rejects extra department fields and accepts an empty AI retry body', async () => {
    const invalid = await api.post('/api/departments').send({ name: 'Fixture', defaultRole: 'mern' })
    expect(invalid.status).toBe(400)
    expect(invalid.body).toEqual({ error: { code: 'INVALID_INPUT', message: 'Invalid request' } })
    const retry = await api.post('/api/ai/retry').send({})
    expect(retry.status).toBe(202)
    expect(retry.body).toEqual({ retried: 0 })
  })

  it('returns the quota message when retrying on an exhausted day', async () => {
    const enabled = { aiEnabled: true, aiBackfillApproved: true, brainer: { dailyLimitReached: async () => true } }
    const retry = await request(createApp(origin, enabled, services)).post('/api/ai/retry').send({})
    expect(retry.status).toBe(429)
    expect(retry.body).toEqual({ error: { code: 'DAILY_LIMIT', message: "Today's quota reached." } })
  })

  it('queues resume reanalysis through the worker and keeps the AI gate', async () => {
    expect((await api.post('/api/ai/reanalyze-resumes')).status).toBe(503)
    const job = { id: 'fixture', startedAt: '2026-12-28T00:00:00.000Z' }
    const enabled = { ...config, aiQueue: { reanalyzeAll: async () => job } }
    const response = await request(createApp(origin, enabled, services)).post('/api/ai/reanalyze-resumes')
    expect(response.status).toBe(202)
    expect(response.body).toEqual(job)
  })
})
