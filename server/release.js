const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { dependencies } = require('./package.json')

async function sourceFiles(directory) {
  const files = []
  const entries = await fs.readdir(path.join(__dirname, directory), { withFileTypes: true })
  for (const entry of entries) {
    const name = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await sourceFiles(name))
    else if (entry.isFile() && entry.name.endsWith('.js')) files.push(name.split(path.sep).join('/'))
  }
  return files
}

async function build() {
  const revision = process.env.GITHUB_SHA
  if (!/^[0-9a-f]{40}$/.test(revision || '')) throw new Error('Expected a GitHub commit SHA')
  const lock = require('./package-lock.json')
  for (const name of ['imapflow', 'html-to-text', 'file-type', 'pdf-parse',
    'mammoth', 'word-extractor', 'tesseract.js', '@tesseract.js-data/eng']) {
    if (!dependencies[name] || dependencies[name] !== lock.packages['node_modules/' + name]?.version) {
      throw new Error('Missing pinned dependency: ' + name)
    }
  }
  const target = path.join(__dirname, 'dist', revision)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.mkdir(target)
  const files = ['package.json', 'package-lock.json', 'README.md', '.env.example', 'server.js', 'ai-reset-legacy.js', 'backfill-headers.js', 'cleanup.js', 'smoke.js', 'preflight.js']
  files.push(...await sourceFiles('src'))
  for (const dir of ['config', 'controllers', 'middleware', 'models', 'routes', 'utils', 'utils/brainer']) {
    for (const entry of await fs.readdir(path.join(__dirname, dir), { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.js')) files.push(dir + '/' + entry.name)
    }
  }
  const hashes = {}
  for (const name of files) {
    const source = path.join(__dirname, name)
    if (!(await fs.lstat(source)).isFile()) throw new Error('Expected regular file')
    const destination = path.join(target, name)
    await fs.mkdir(path.dirname(destination), { recursive: true })
    const bytes = await fs.readFile(source)
    await fs.writeFile(destination, bytes)
    hashes[name] = createHash('sha256').update(bytes).digest('hex')
  }
  await fs.writeFile(path.join(target, 'release.json'), JSON.stringify({ revision, hashes }, null, 2))
}

build().catch(error => { console.error(error.message); process.exitCode = 1 })
