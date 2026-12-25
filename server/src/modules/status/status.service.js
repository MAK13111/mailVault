import mongoose from 'mongoose'
import { verifyLogin } from '../mailbox/mailbox-imap.js'
import { isReachable } from './connectivity.js'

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
export { checkConnection }
