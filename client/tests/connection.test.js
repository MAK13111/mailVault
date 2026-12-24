import test from 'node:test'
import assert from 'node:assert/strict'
import { connectionState } from '../src/connection.js'

test('online requires a successful, connected response', () => {
  const data = { connectionStatus: 'connected' }
  assert.equal(connectionState(true, data), 'online')
  assert.equal(connectionState(false, data), 'unavailable')
  assert.equal(connectionState(true, null), 'unavailable')
})

for (const [code, expected] of Object.entries({
  OFFLINE: 'offline',
  WRONG_CREDENTIALS: 'credentials',
  DB_UNAVAILABLE: 'database',
  CONNECTION_LIMIT: 'limit',
  UNKNOWN: 'unavailable',
})) {
  test(code, () => {
    assert.equal(connectionState(false, { error: { code } }), expected)
  })
}
