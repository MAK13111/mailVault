const mongoose = require('mongoose')
const { isReachable } = require('../utils/connectivity')
const { verifyLogin } = require('../utils/imap')

async function databaseAvailable() {
  const { connection } = mongoose
  if (connection.readyState !== 1) return false
  try {
    await connection.db.command({ ping: 1 }, { timeoutMS: 3000 })
    return true
  } catch {
    return false
  }
}

const checks = { isReachable, databaseAvailable, verifyLogin }

async function checkConnection(config, services = checks) {
  if (!await services.isReachable(config)) return 'OFFLINE'
  if (!await services.databaseAvailable()) return 'DB_UNAVAILABLE'
  return services.verifyLogin(config)
}

const errors = {
  OFFLINE: [503, 'Offline'],
  DB_UNAVAILABLE: [503, 'Database unavailable'],
  WRONG_CREDENTIALS: [401, 'Check mailbox address and password'],
  CONNECTION_LIMIT: [429, 'IMAP connection limit reached'],
  INTERNAL: [500, 'Unable to verify mail connection']
}

function statusHandler(config, services) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    let code
    try {
      code = await checkConnection(config, services)
    } catch {
      code = 'INTERNAL'
    }
    if (code === 'connected') return res.json({ connectionStatus: code })
    if (!Object.hasOwn(errors, code)) code = 'INTERNAL'
    const [status, message] = errors[code]
    return res.status(status).json({ error: { code, message } })
  }
}

module.exports = { checkConnection, statusHandler, errors }

