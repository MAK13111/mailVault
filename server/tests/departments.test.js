const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { Department, Candidate, MailAnalysis } = require('../src/config/models')
const { createApp } = require('../server')
const { seedDepartments } = require('../src/modules/department/department.service')

test('seed the three Phase 2 departments once without replacing existing skills', async t => {
  let operations
  let migrated
  t.mock.method(Department, 'exists', async () => operations ? { _id: 'existing' } : null)
  t.mock.method(Department, 'bulkWrite', async writes => {
    if (operations) migrated = writes
    else operations = writes
  })
  await seedDepartments()
  assert.deepEqual(operations.map(item => item.updateOne.update.$setOnInsert), [
    { name: 'Robotics & Automation', defaultRole: 'robotics', requiredSkills: ['PLC', 'SCADA', 'robotics', 'ROS', 'Arduino', 'sensors'] },
    { name: 'Full Stack MERN', defaultRole: 'mern', requiredSkills: ['MongoDB', 'Express', 'React', 'Node.js', 'JavaScript'] },
    { name: 'Software Developer', defaultRole: 'software', requiredSkills: ['programming', 'data structures', 'Git', 'SQL', 'APIs'] },
  ])
  assert.equal(Department.bulkWrite.mock.callCount(), 1)
  await seedDepartments()
  assert.equal(Department.bulkWrite.mock.callCount(), 2)
  assert.ok(migrated.every(item => !item.updateOne.upsert && !item.updateOne.update.$set.requiredSkills))
  const nameIndex = Department.schema.indexes().find(([key]) => key.name === 1)
  assert.equal(nameIndex[1].unique, true)
  assert.equal(nameIndex[1].collation.strength, 2)
})

test('department API lists, adds, edits, rejects duplicates and deactivates', async t => {
  const id = '0123456789abcdef01234567'
  const missingId = '111111111111111111111111'
  const rows = new Map()
  t.mock.method(Candidate, 'find', () => ({ lean: () => ({ cursor: () => [] }) }))
  t.mock.method(Department, 'find', () => ({ sort: () => ({ lean: async () => [...rows.values()] }) }))
  t.mock.method(Department, 'create', async fields => {
    if ([...rows.values()].some(row => row.name.toLowerCase() === fields.name.toLowerCase())) {
      throw Object.assign(new Error(), { code: 11000 })
    }
    const row = { _id: id, requiredSkills: [], isActive: true, description: '', ...fields }
    rows.set(id, row)
    return row
  })
  t.mock.method(Department, 'findByIdAndUpdate', async (key, fields) => {
    if (!rows.has(key)) return null
    const row = { ...rows.get(key), ...fields }
    rows.set(key, row)
    return row
  })

  const server = createApp('http://localhost:5173', {}).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/api/departments'
  async function api(method, path, body, status) {
    const response = await fetch(url + path, {
      method,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    })
    assert.equal(response.status, status)
    return response.json()
  }

  assert.deepEqual(await api('GET', '', null, 200), { items: [] })
  await api('POST', '', { name: ' ' }, 400)
  assert.deepEqual(await api('POST', '', { name: 'Systems', defaultRole: 'mern' }, 400), {
    error: { code: 'INVALID_INPUT', message: 'Invalid request' },
  })
  assert.deepEqual(await api('GET', '', null, 200), { items: [] })
  const added = await api('POST', '', { name: ' Systems ', requiredSkills: [' Python ', 'python', 'SQL'] }, 201)
  assert.deepEqual(added, {
    id, name: 'Systems', requiredSkills: ['Python', 'SQL'], isActive: true,
    description: '', updatedAt: added.updatedAt,
  })
  assert.ok(Number.isFinite(Date.parse(added.updatedAt)))
  assert.equal((await api('POST', '', { name: 'systems' }, 409)).error.code, 'DEPARTMENT_EXISTS')
  await api('PATCH', '/' + id, { isActive: 'false' }, 400)
  await api('PATCH', '/' + id, { requiredSkills: [' '] }, 400)
  await api('PATCH', '/' + id, { unknown: true }, 400)
  await api('PATCH', '/invalid', { isActive: false }, 400)
  await api('PATCH', '/' + missingId, { isActive: false }, 404)
  const changed = await api('PATCH', '/' + id, { description: ' Updated ', requiredSkills: ['Go'] }, 200)
  assert.equal(changed.description, 'Updated')
  assert.deepEqual(changed.requiredSkills, ['Go'])
  assert.equal((await api('PATCH', '/' + id, { isActive: false }, 200)).isActive, false)
  assert.equal((await api('GET', '', null, 200)).items[0].name, 'Systems')
})

test('Phase 2 model defaults and validation keep unrated candidates and unfinished analyses distinct', async () => {
  const candidate = new Candidate({ sourceKey: 'file_fixture' })
  assert.equal(candidate.priority, 'not_rated')
  assert.equal(candidate.resumeProfile, undefined)
  assert.equal(candidate.workMode, 'not_stated')
  await candidate.validate()
  await assert.rejects(new Candidate({ sourceKey: 'file_fixture#2', resumeProfile: { overallScore: 101 } }).validate(), error => Boolean(error.errors['resumeProfile.overallScore']))
  const analysis = new MailAnalysis({ emailId: '0123456789abcdef01234567' })
  assert.equal(analysis.status, 'pending')
  assert.equal(analysis.category, undefined)
  await analysis.validate()
})
