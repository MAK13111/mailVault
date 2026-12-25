const path = require('node:path')
const mongoose = require('mongoose')
const { readConfig } = require('./config/env')
const { connectDatabase } = require('./config/connection.db')
const { resetLegacyAi } = require('./src/modules/resume/reset-legacy-ai.service')
const { pruneAiSchema } = require('./src/modules/resume/prune-ai-schema.service')

async function main() {
  const args = process.argv.slice(2)
  if (args.some(arg => !['--confirm', '--prune-fields'].includes(arg)) || new Set(args).size !== args.length) throw new Error('INVALID_ARGUMENT')
  require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true })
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
