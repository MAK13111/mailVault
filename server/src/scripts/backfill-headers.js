import path from 'node:path'
import mongoose from 'mongoose'
import { readConfig, serverRoot } from '../config/env.js'
import { connectDatabase } from '../config/db.js'
import { backfillHeaders } from '../modules/mail/header-backfill.service.js'
import { loginError } from '../modules/mailbox/mailbox-imap.js'
import dotenv from 'dotenv'

async function main() {
  dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true })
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
