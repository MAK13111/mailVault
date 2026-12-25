import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'

const run = promisify(execFile)
const serverRoot = path.resolve(import.meta.dirname, '..')
const loadApp = `
  import assert from 'node:assert/strict'
  import mongoose from 'mongoose'
  import { createApp } from './server.js'
  assert.equal(mongoose.connection.readyState, 0)
  assert.equal(typeof createApp('http://127.0.0.1:5173').listen, 'function')
  assert.equal(mongoose.connection.readyState, 0)
`

test('the server entry can construct an app without connecting to MongoDB or opening a listener', async () => {
  const result = await run(process.execPath, ['--input-type=module', '-e', loadApp], { cwd: serverRoot, timeout: 15000 })
  assert.equal(result.stdout, '')
  assert.equal(result.stderr, '')
})

test('a release includes a loadable server entry and excludes private workspace files', async t => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'mail-reader-release-'))
  t.after(() => fs.rm(workspace, { recursive: true, force: true }))
  const files = ['release.js', 'package.json', 'package-lock.json', 'README.md', '.env.example', 'server.js',
    'ai-reset-legacy.js', 'backfill-headers.js', 'cleanup.js', 'smoke.js', 'preflight.js']
  for (const file of files) {
    await fs.copyFile(path.join(serverRoot, file), path.join(workspace, file))
  }
  for (const directory of ['config', 'controllers', 'middleware', 'models', 'routes', 'utils', 'src']) {
    const source = path.join(serverRoot, directory)
    const metadata = await fs.stat(source).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (metadata?.isDirectory()) await fs.cp(source, path.join(workspace, directory), { recursive: true })
  }
  await fs.writeFile(path.join(workspace, '.env'), 'MAIL_PASSWORD=synthetic-release-fixture\n')
  await fs.mkdir(path.join(workspace, 'Storage'))
  const revision = 'a'.repeat(40)
  await run(process.execPath, ['release.js'], { cwd: workspace, env: { ...process.env, GITHUB_SHA: revision }, timeout: 15000 })
  const artifact = path.join(workspace, 'dist', revision)
  const manifest = JSON.parse(await fs.readFile(path.join(artifact, 'release.json'), 'utf8'))
  assert.equal(manifest.revision, revision)
  assert.ok(manifest.hashes['server.js'])
  assert.ok(manifest.hashes['.env.example'])
  assert.ok(manifest.hashes['src/modules/brainer/prompts.js'])
  assert.equal(manifest.hashes['.env'], undefined)
  assert.equal((await fs.readdir(artifact)).includes('Storage'), false)
  await fs.symlink(path.join(serverRoot, 'node_modules'), path.join(artifact, 'node_modules'), 'junction')
  await run(process.execPath, ['--input-type=module', '-e', loadApp], { cwd: artifact, timeout: 15000 })
  await assert.rejects(run(process.execPath, ['server.js'], {
    cwd: artifact,
    env: { ...process.env, MONGODB_URI: '' },
    timeout: 15000,
  }), error => error.code === 1 && error.stderr.trim() === 'Startup failed. Check environment settings and port.')
})
