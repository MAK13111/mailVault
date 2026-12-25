import path from 'node:path'
import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { readConfig } from './src/config/env.js'
import dotenv from 'dotenv'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

async function preflight() {
  dotenv.config({ path: path.join(import.meta.dirname, '.env'), quiet: true })
  if (require('node:fs').existsSync(path.join(import.meta.dirname, 'release.json'))) {
    const { revision, hashes } = require('./release.json')
    for (const [name, expected] of Object.entries(hashes)) {
      const bytes = await fs.readFile(path.join(import.meta.dirname, name))
      if (createHash('sha256').update(bytes).digest('hex') !== expected) {
        throw Object.assign(new Error(), { code: 'BAD_RELEASE' })
      }
    }
    console.log('Verified package files for revision ' + revision)
  }
  const config = readConfig(process.env)
  if (!/^mongodb(\+srv)?:\/\//.test(config.mongoUri)) throw new Error()
  for (const name of ['imapflow', 'html-to-text', 'file-type', 'pdf-parse',
    'mammoth', 'word-extractor', 'tesseract.js', '@tesseract.js-data/eng']) {
    require.resolve(name)
  }
  const storage = config.storagePath
  const info = await fs.lstat(storage)
  if (!info.isDirectory()) throw new Error()
  await fs.access(storage, fs.constants.R_OK | fs.constants.W_OK)
  console.log('Local settings, module resolution and storage permissions passed. No remote services contacted.')
}

preflight().catch(error => {
  if (error.code === 'BAD_RELEASE') { console.error('Release files changed. Extract a fresh copy.'); process.exitCode = 1; return }
  console.error(error.code === 'MODULE_NOT_FOUND' ? 'Missing runtime dependencies. Use the verified release lockfile.' :
    'Check environment settings and ensure the storage directory exists and is writable.')
  process.exitCode = 1
})
