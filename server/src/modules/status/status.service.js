const mongoose = require('mongoose')
const { verifyLogin } = require('../mailbox/mailbox-imap')
const { isReachable } = require('./connectivity')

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

module.exports = { checkConnection }
