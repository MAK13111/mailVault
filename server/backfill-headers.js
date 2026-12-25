const path = require('node:path')
const mongoose = require('mongoose')
const { readConfig } = require('./config/env')
const { connectDatabase } = require('./config/connection.db')
const { backfillHeaders } = require('./src/modules/mail/header-backfill.service')
const { loginError } = require('./src/modules/mailbox/mailbox-imap')

async function main() {
  require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true })
  try {
    const config = readConfig(process.env)
    await connectDatabase(config.mongoUri)
    console.log('Header backfill complete', await backfillHeaders(config))
  } finally {
    await mongoose.disconnect()
  }
}

main().catch(error => {
  console.error('Header backfill incomplete.', error.message === 'DB_UNAVAILABLE' ? 'DB_UNAVAILABLE' : loginError(error))
  if (error.backfillCounts) console.error('Saved progress', error.backfillCounts)
  process.exitCode = 1
})
