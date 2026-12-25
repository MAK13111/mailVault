const test = require('node:test')
const assert = require('node:assert/strict')
const { createBrainer } = require('../src/modules/brainer/brainer.service')
const { readConfig } = require('../src/config/env')

const emailId = '0123456789abcdef01234567'
const decision = { ranking: [] }
const fakeKey = 'fake-authorization-key'
const defaults = { aiEnabled: true, aiDailyLimit: 1000, openRouterApiKey: fakeKey }
const model = (name, overrides = {}) => ({
  id: name + ':free', pricing: { prompt: '0', completion: '0', request: '0' },
  architecture: { input_modalities: ['text'], output_modalities: ['text'] },
  context_length: 8000, supported_parameters: ['response_format'], ...overrides,
})
const score = value => ({ benchmarks: { artificial_analysis: { intelligence_index: value } } })
const response = (data, status = 200) => ({ status, ok: status < 400, json: async () => data })
const answer = (content = JSON.stringify(decision)) => response({
  choices: [{ message: { content } }], provider: 'fixture', usage: { prompt_tokens: 40, completion_tokens: 12 },
})

function harness({ config = {}, catalog = [model('example', score(20))], completion = () => answer(),
  publicCatalog = [], initially = '2026-12-24T00:00:00.000Z' } = {}) {
  let time = Date.parse(initially)
  let timer
  let currentCatalog = catalog
  const calls = []
  const rows = []
  const match = (row, filter) => Object.entries(filter).every(([key, value]) => row[key] === value)
  const requests = {
    find({ status, createdAt }) {
      return { select: () => ({ lean: async () => rows.filter(row => row.status === status && row.createdAt >= createdAt.$gte) }) }
    },
    findOne(filter) {
      const query = {
        sort: () => query,
        select: () => query,
        lean: async () => [...rows].reverse().find(row => match(row, filter)),
      }
      return query
    },
    async countDocuments({ createdAt }) {
      return rows.filter(row => row.createdAt >= createdAt.$gte && row.createdAt < createdAt.$lt).length
    },
    async create(row) {
      const saved = { ...row, _id: String(rows.length + 1) }
      rows.push(saved)
      return saved
    },
    async updateOne({ _id }, update) {
      const row = rows.find(item => item._id === _id)
      Object.assign(row, update.$set)
      for (const key of Object.keys(update.$unset || {})) delete row[key]
    },
  }
  const brainer = createBrainer({ ...defaults, ...config }, {
    requests,
    now: () => time,
    wait: async delay => { time += delay },
    schedule(fn, period) { timer = { fn, period }; return timer },
    cancel() { timer = null },
    async fetcher(url, options) {
      const route = new URL(url).pathname
      assert.equal(options.headers.Authorization, 'Bearer ' + fakeKey)
      assert.equal(options.redirect, 'error')
      const body = options.body ? JSON.parse(options.body) : null
      const call = { route, body, time }
      calls.push(call)
      if (route.endsWith('/models/user')) {
        if (currentCatalog === null) throw new Error('private network error')
        return response({ data: currentCatalog })
      }
      if (route.endsWith('/models')) return response({ data: publicCatalog })
      return completion(body, calls.filter(item => item.body).length)
    },
  })
  return {
    brainer, calls, rows, requests, activeTimer: () => timer,
    setCatalog: rows => { currentCatalog = rows },
    advance: delta => { time += delta },
  }
}

function rank(brainer, subject = 'Fixture job application') {
  return brainer.run({ task: 'rank_resumes', context: { role: subject, candidates: [] } })
}

test('disabled Brainer sends nothing and environment defaults to off', async () => {
  const h = harness({ config: { aiEnabled: false } })
  await h.brainer.start()
  await assert.rejects(rank(h.brainer), { code: 'AI_DISABLED' })
  assert.equal(h.calls.length, 0)
  assert.equal(h.activeTimer(), undefined)
  const env = { MONGODB_URI: 'fake', MAIL_USER: 'fixture@example.test', MAIL_PASSWORD: 'fixture', IMAP_HOST: 'example.test' }
  assert.equal(readConfig(env).aiEnabled, false)
  assert.equal(readConfig(env).aiDailyLimit, 1000)
  assert.equal(readConfig({ ...env, AI_DAILY_LIMIT: '17' }).aiDailyLimit, 17)
  assert.throws(() => readConfig({ ...env, AI_DAILY_LIMIT: '1001' }), /AI_DAILY_LIMIT/)
})

test('startup ranks only eligible free models, refreshes in six hours and keeps its list on outage', async () => {
  const eligible = model('fallback-score')
  const h = harness({
    catalog: [
      model('known', score(32)), eligible, model('unscored'),
      model('paid', { id: 'paid', ...score(100) }),
      model('costly', { pricing: { prompt: '0', completion: '0.001' }, ...score(100) }),
      model('unknown-price', { pricing: { prompt: null, completion: '0' } }),
      model('expired', { expiration_date: '2026-12-23', ...score(100) }),
      model('no-json', { supported_parameters: [], ...score(100) }),
      model('short', { context_length: 7999, ...score(100) }),
      model('audio', { architecture: { input_modalities: ['text'], output_modalities: ['audio'] }, ...score(100) }),
    ],
    publicCatalog: [{ id: eligible.id, ...score(39) }],
  })
  await h.brainer.start()
  assert.equal(h.activeTimer().period, 6 * 3600000)
  assert.deepEqual(h.calls.map(item => item.route), ['/api/v1/models/user', '/api/v1/models'])
  assert.equal((await rank(h.brainer)).modelId, eligible.id)
  const body = h.calls.at(-1).body
  assert.deepEqual(body.response_format, { type: 'json_object' })
  assert.equal(body.provider.data_collection, 'allow')
  assert.equal(body.provider.require_parameters, true)
  assert.deepEqual(body.provider.max_price, { prompt: 0, completion: 0, request: 0 })
  h.setCatalog(null)
  await h.activeTimer().fn()
  assert.equal((await rank(h.brainer, 'Network changed')).modelId, eligible.id)
  h.setCatalog([model('new-best', score(50))])
  await h.activeTimer().fn()
  assert.equal((await rank(h.brainer, 'Refreshed')).modelId, 'new-best:free')
  h.brainer.stop()
  assert.equal(h.activeTimer(), null)
})

test('fallback logs attempts, uses spacing, skips a rate limited model and reuses validated output', async () => {
  const h = harness({
    catalog: ['first', 'second', 'third'].map((name, index) => model(name, score(3 - index))),
    completion: (body, count) => count === 1 ? response({}, 429) : count === 2 ? answer('invalid json') : answer(),
  })
  await h.brainer.start()
  const result = await rank(h.brainer)
  assert.deepEqual(result, { output: decision, modelId: 'third:free', requestId: '3' })
  assert.deepEqual(h.rows.map(row => [row.attempt, row.status]), [[1, 'rate_limited'], [2, 'invalid_output'], [3, 'success']])
  assert.equal(h.rows[2].inputTokens, 40)
  assert.equal(h.rows[2].providerName, 'fixture')
  assert.doesNotMatch(JSON.stringify(h.rows), /fake-authorization-key|Fixture job application/)
  delete h.rows[2].rawResponse
  assert.deepEqual(await rank(h.brainer), result)
  assert.equal(h.rows.length, 3)
  await rank(h.brainer, 'New data')
  assert.equal(h.calls.at(-1).body.model, 'second:free')
  h.advance(600000)
  await rank(h.brainer, 'Newer data')
  assert.equal(h.calls.at(-1).body.model, 'first:free')
  const timings = h.calls.filter(call => call.body).map(call => call.time)
  assert.ok(timings.slice(1).every((time, index) => time - timings[index] >= 3000))
})

test('daily limit counts failed attempts, resets at UTC midnight and serializes callers', async () => {
  const h = harness({
    config: { aiDailyLimit: 1 },
    completion: (body, count) => count === 1 ? response({}, 502) : answer(),
  })
  await h.brainer.start()
  const results = await Promise.allSettled([rank(h.brainer), rank(h.brainer, 'Concurrent request')])
  assert.deepEqual(results.map(result => result.reason.code), ['RETRY_LATER', 'DAILY_LIMIT'])
  assert.equal(h.rows.length, 1)
  assert.equal(h.brainer.pauseReason(), 'DAILY_LIMIT')
  h.advance(24 * 3600000)
  assert.equal((await rank(h.brainer)).output.ranking.length, 0)
  assert.equal(h.rows.length, 2)
})

test('invalid key pauses without trying another model and three malformed replies fail', async () => {
  const models = ['one', 'two', 'three', 'four'].map((name, i) => model(name, score(10 - i)))
  const badKey = harness({ catalog: models, completion: () => response({}, 401) })
  await badKey.brainer.start()
  await assert.rejects(rank(badKey.brainer), { code: 'INVALID_API_KEY' })
  await assert.rejects(rank(badKey.brainer), { code: 'INVALID_API_KEY' })
  assert.equal(badKey.rows.length, 1)
  const malformed = harness({ catalog: models, completion: () => answer('{"category":"injection"}') })
  await malformed.brainer.start()
  await assert.rejects(rank(malformed.brainer), { code: 'INVALID_OUTPUT' })
  assert.equal(malformed.rows.length, 3)
  const unavailable = harness({ catalog: [model('paid', { id: 'paid' })] })
  await unavailable.brainer.start()
  await assert.rejects(rank(unavailable.brainer), { code: 'NO_FREE_MODEL' })
  assert.equal(unavailable.rows.length, 0)
})

test('a timeout while reading the response body stays retryable', async () => {
  const h = harness({ completion: () => ({
    ok: true, status: 200,
    async json() { throw Object.assign(new Error('Fixture timeout'), { name: 'TimeoutError' }) },
  }) })
  await h.brainer.start()
  await assert.rejects(rank(h.brainer), { code: 'RETRY_LATER' })
  assert.equal(h.rows[0].errorCode, 'NETWORK_ERROR')
  assert.equal(h.rows[0].status, 'error')
})

test('startup restores a recently rate-limited model cooldown from request metadata', async () => {
  const h = harness({ catalog: [model('first', score(2)), model('next', score(1))] })
  h.rows.push({
    _id: '1', status: 'rate_limited', modelId: 'first:free',
    createdAt: new Date('2026-12-23T23:56:00.000Z'), latencyMs: 100,
  })
  await h.brainer.start()
  assert.equal((await rank(h.brainer)).modelId, 'next:free')
})

test('resume document requests send masked text and company context without mail content', async () => {
  const section = { items: ['PLC'], reason: 'Fixture experience', score: 71 }
  const sections = Object.fromEntries(['skills', 'strengths', 'experience', 'projects', 'industryRelevance']
    .map(key => [key, section]))
  const output = { candidates: [{ name: 'Example', experienceYears: 2, departmentId: null,
    workMode: 'not_stated', fieldWork: 'not_stated', workLocation: null, overallScore: 71, sections }] }
  const h = harness({ completion: () => answer(JSON.stringify(output)) })
  await h.brainer.start()
  const result = await h.brainer.run({ task: 'analyze_resume_document', emailId, accountId: emailId, fileId: 'file_a', context: {
    text: 'Fixture resume test@example.test +91 (98765) 43210',
    body: 'Private email fixture', subject: 'Private subject fixture', industries: 'Industrial automation',
  } })
  assert.deepEqual(result.output, output)
  const payload = JSON.parse(h.calls.at(-1).body.messages[1].content)
  assert.deepEqual(payload, { text: 'Fixture resume [email] [phone]', industries: 'Industrial automation', departments: [] })
  assert.equal(h.rows[0].promptVersion, 'resume-document-v1')
  assert.equal(h.rows[0].fileId, 'file_a')
  assert.equal(h.calls.filter(call => call.body).length, 1)
  const second = { task: 'analyze_resume_document', emailId, accountId: emailId, fileId: 'file_b',
    context: { text: 'Fixture resume test@example.test +91 (98765) 43210', industries: 'Industrial automation' } }
  await h.brainer.run(second)
  await h.brainer.run(second)
  assert.deepEqual(h.rows.map(row => row.fileId), ['file_a', 'file_b'])
  assert.equal(h.calls.filter(call => call.body).length, 2)
})

test('a resume request without attachment identity does not call a model or consume a request', async () => {
  const h = harness()
  await h.brainer.start()
  await assert.rejects(h.brainer.run({ task: 'analyze_resume_document', emailId,
    context: { text: 'Synthetic resume fixture' } }), { code: 'ATTACHMENT_REQUIRED' })
  assert.equal(h.calls.filter(call => call.body).length, 0)
  assert.deepEqual(h.rows, [])
})

test('consecutive AI requests contain only the current prompt and input', async () => {
  const h = harness()
  await h.brainer.start()
  const roles = ['Synthetic controls role', 'Synthetic drafting role']
  for (const role of roles) await rank(h.brainer, role)

  const requests = h.calls.filter(call => call.route.endsWith('/chat/completions'))
  assert.equal(requests.length, 2)
  for (const [index, { body }] of requests.entries()) {
    assert.deepEqual(body.messages.map(message => message.role), ['system', 'user'])
    assert.deepEqual(JSON.parse(body.messages[1].content), { role: roles[index], candidates: [] })
    assert.equal(body.session_id, undefined)
    assert.equal(body.previous_response_id, undefined)
  }
})
