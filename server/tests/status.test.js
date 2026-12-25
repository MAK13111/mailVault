const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { createApp } = require('../server')
const { isReachable } = require('../src/modules/status/connectivity')

test('network probe closes its socket on success, timeout and connection failure', async () => {
  for (const event of ['connect', 'timeout', 'error']) {
    const socket = new EventEmitter()
    let destroyed = false
    socket.destroy = () => { destroyed = true }
    socket.setTimeout = (ms, fn) => {
      assert.equal(ms, 5000)
      socket.once('timeout', fn)
    }
    const result = isReachable({ imapHost: 'imap.hostinger.com', imapPort: 1993 }, options => {
      assert.deepEqual(options, { host: 'imap.hostinger.com', port: 1993 })
      return socket
    })
    socket.emit(event)
    assert.equal(await result, event === 'connect')
    assert.equal(destroyed, true)
  }
})

for (const [result, status, message, checks] of [
  ['connected', 200, null, ['network', 'database', 'login']],
  ['OFFLINE', 503, 'Offline', ['network']],
  ['DB_UNAVAILABLE', 503, 'Database unavailable', ['network', 'database']],
  ['WRONG_CREDENTIALS', 401, 'Check mailbox address and password', ['network', 'database', 'login']],
  ['CONNECTION_LIMIT', 429, 'IMAP connection limit reached', ['network', 'database', 'login']],
  ['INTERNAL', 500, 'Unable to verify mail connection', ['network', 'database', 'login']]
]) {
  test('GET /api/status returns ' + result, async t => {
    const executed = []
    const config = { mailPassword: 'secret-fixture' }
    const services = {
      isReachable: async () => {
        executed.push('network')
        return result !== 'OFFLINE'
      },
      databaseAvailable: async () => {
        executed.push('database')
        return result !== 'DB_UNAVAILABLE'
      },
      verifyLogin: async settings => {
        executed.push('login')
        if (result === 'INTERNAL') throw new Error(settings.mailPassword)
        return result
      }
    }
    const server = createApp('http://localhost:5173', config, services).listen(0, '127.0.0.1')
    t.after(() => server.close())
    await once(server, 'listening')
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/status')
    assert.equal(response.status, status)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(executed, checks)
    const body = await response.json()
    assert.equal(JSON.stringify(body).includes(config.mailPassword), false)
    if (status === 200) assert.deepEqual(body, { connectionStatus: 'connected' })
    else assert.deepEqual(body, { error: { code: result, message } })
  })
}

const { verifyLogin } = require('../src/modules/mailbox/mailbox-imap')

for (const [failure, expected] of [
  [null, 'connected'],
  [{ authenticationFailed: true }, 'WRONG_CREDENTIALS'],
  [{ serverResponseCode: 'LIMIT', authenticationFailed: true }, 'CONNECTION_LIMIT'],
  [{ serverResponseCode: 'UNAVAILABLE', responseText: 'Too many simultaneous connections' }, 'CONNECTION_LIMIT'],
  [{ code: 'ETIMEDOUT' }, 'OFFLINE'],
  [{ code: 'CERT_HAS_EXPIRED' }, 'INTERNAL']
]) {
  test('IMAP login only, single attempt and cleanup for ' + expected, async () => {
    let attempts = 0
    let closed = false
    class Client extends EventEmitter {
      constructor(options) {
        super()
        assert.equal(options.host, 'imap.hostinger.com')
        assert.equal(options.port, 993)
        assert.equal(options.secure, true)
        assert.equal(options.tls.rejectUnauthorized, true)
        assert.equal(options.verifyOnly, true)
        assert.equal(options.logger, false)
        assert.equal(options.includeMailboxes, false)
        assert.equal(options.auth.pass, 'abcd efgh ijkl mnop')
      }
      async connect() {
        attempts++
        if (failure) throw failure
      }
      close() { closed = true }
    }
    const result = await verifyLogin({ mailUser: 'test@example.org', mailPassword: 'abcd efgh ijkl mnop', imapHost: 'imap.hostinger.com', imapPort: 993 }, Client)
    assert.equal(result, expected)
    assert.equal(attempts, 1)
    assert.equal(closed, true)
  })
}
