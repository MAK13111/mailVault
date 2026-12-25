import path from 'node:path'
import mongoose from 'mongoose'
import { readConfig } from './src/config/env.js'
import { connectDatabase } from './src/config/db.js'
import { resetLegacyAi } from './src/modules/resume/reset-legacy-ai.service.js'
import { pruneAiSchema } from './src/modules/resume/prune-ai-schema.service.js'
import dotenv from 'dotenv'

async function main() {
  const args = process.argv.slice(2)
  if (args.some(arg => !['--confirm', '--prune-fields'].includes(arg)) || new Set(args).size !== args.length) throw new Error('INVALID_ARGUMENT')
  dotenv.config({ path: path.join(import.meta.dirname, '.env'), quiet: true })
  const config = readConfig(process.env)
  if (config.aiEnabled || config.aiBackfillApproved) throw new Error('DISABLE_AI_BEFORE_RESET')
  const apply = args.includes('--confirm')
  const prune = args.includes('--prune-fields')
  if (prune && !apply) {
    await mongoose.connect(config.mongoUri, { tls: true, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 })
  } else {
    await connectDatabase(config.mongoUri)
  }
  const result = prune ? await pruneAiSchema(apply) : await resetLegacyAi(apply)
  console.log('Legacy AI cleanup', result)
}

main().catch(error => {
  console.error('Legacy AI reset stopped.', /^[A-Z_]+$/.test(error.message) ? error.message : 'RESET_ERROR')
  process.exitCode = 1
}).finally(() => mongoose.disconnect())
