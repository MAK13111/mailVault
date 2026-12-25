import { serverRoot } from '../config/env.js'
import path from 'node:path'
import fs from 'node:fs/promises'
import readline from 'node:readline/promises'
import mongoose from 'mongoose'
import models from '../config/models.js'
import dotenv from 'dotenv'
import { isEntrypoint } from '../utils/entrypoint.js'

async function storageEntries(root) {
  const files = []
  const dirs = []
  if (!path.isAbsolute(root) || path.parse(root).root === root) throw new Error('Unsafe storage path')
  const stat = await fs.lstat(root).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!stat) return { files, dirs }
  if (!stat.isDirectory()) throw new Error('Invalid storage directory')
  for (const item of await fs.readdir(root, { withFileTypes: true })) {
    const temp = item.name === '.tmp'
    if (!temp && !/^file_[a-f0-9]{64}$/.test(item.name)) continue
    if (!item.isDirectory()) throw new Error('Unexpected storage entry')
    const dir = path.join(root, item.name)
    const entries = await fs.readdir(dir, { withFileTypes: true })
    const pattern = temp ? /^[a-f0-9-]{36}\.part$/ : /^(metadata\.json|file\.(pdf|docx?))$/
    const owned = entries.filter(entry => entry.isFile() && pattern.test(entry.name))
    for (const entry of owned) files.push(path.join(dir, entry.name))
    if (!temp && owned.length === entries.length) dirs.push(dir)
  }
  return { files, dirs }
}

async function cleanup(root, confirm) {
  const database = mongoose.connection.name
  const collections = Object.values(models)
  const counts = await Promise.all(collections.map(model => model.countDocuments()))
  const { files, dirs } = await storageEntries(root)
  const phrase = 'DELETE ' + database
  const preview = { database, root, records: counts.reduce((sum, n) => sum + n, 0), files: files.length }
  if (await confirm(preview, phrase) !== phrase) return false
  for (const file of files) await fs.unlink(file)
  for (const dir of dirs) await fs.rmdir(dir)
  for (const model of collections) await model.deleteMany({})
  return true
}

async function main() {
  dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true })
  if (!process.stdin.isTTY || !process.env.MONGODB_URI) throw new Error('Interactive terminal and database required')
  const root = path.resolve(serverRoot, process.env.STORAGE_PATH || 'Storage')
  await mongoose.connect(process.env.MONGODB_URI, { tls: true, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 })
  const terminal = readline.createInterface({ input: process.stdin, output: process.stdout })
  try {
    const removed = await cleanup(root, ({ database, root, records, files }, phrase) => {
      console.log('Stop the server first. This permanently deletes saved data for ALL app accounts.')
      console.log({ database, root, records, files })
      return terminal.question('Type "' + phrase + '" to confirm, or press Enter to cancel. ')
    })
    console.log(removed ? 'Saved application data removed.' : 'Cancelled. No data removed.')
  } finally {
    terminal.close()
    await mongoose.disconnect()
  }
}

if (isEntrypoint(import.meta.url)) main().catch(() => {
  console.error('Cleanup could not finish. Check the database, storage path and file permissions.')
  process.exitCode = 1
})
export { cleanup }
