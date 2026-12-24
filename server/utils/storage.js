const fs = require('node:fs/promises')
const { createWriteStream, createReadStream } = require('node:fs')
const { Buffer } = require('node:buffer')
const { randomUUID, createHash } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const path = require('node:path')
const yauzl = require('yauzl')

const limit = 25 * 1024 * 1024
const types = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
}

function documentInfo(node) {
  const originalName = node.dispositionParameters?.filename || node.parameters?.name || ''
  const mimeType = (node.type || '').toLowerCase()
  const extension = path.extname(originalName).slice(1).toLowerCase() ||
    Object.keys(types).find(key => types[key] === mimeType)
  if (!Object.hasOwn(types, extension)) return null
  return { originalName, extension, mimeType, partId: node.part || '1' }
}

function filePath(root, fileId, extension) {
  if (!/^file_[a-f0-9]{64}$/.test(fileId) || !Object.hasOwn(types, extension)) {
    throw new Error('Invalid stored file reference')
  }
  return path.join(root, fileId, 'file.' + extension)
}

async function prepareStorage(root) {
  const dir = path.join(root, '.tmp')
  await fs.mkdir(dir, { recursive: true })
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^[a-f0-9-]{36}\.part$/.test(entry.name)) {
      await fs.unlink(path.join(dir, entry.name))
    }
  }
}

async function stage(root, content) {
  const temp = path.join(root, '.tmp', randomUUID() + '.part')
  const hash = createHash('sha256')
  let sizeBytes = 0
  async function* measure(source) {
    for await (const chunk of source) {
      sizeBytes += chunk.length
      if (sizeBytes > limit) throw Object.assign(new Error('Exceeds 25 MB'), { code: 'TOO_LARGE' })
      hash.update(chunk)
      yield chunk
    }
  }
  try {
    await pipeline(content, measure, createWriteStream(temp, { flags: 'wx' }))
    return { temp, sizeBytes, sha256: hash.digest('hex') }
  } catch (error) {
    await fs.rm(temp, { force: true })
    throw error
  }
}

function isDocx(file) {
  return new Promise((resolve, reject) => {
    function invalid(error) {
      if (error.code && ['EIO', 'ENOENT', 'EACCES'].includes(error.code)) reject(error)
      else resolve(false)
    }
    yauzl.open(file, { lazyEntries: true }, (error, zip) => {
      if (error) return invalid(error)
      const needed = new Set(['[Content_Types].xml', 'word/document.xml'])
      zip.once('error', invalid)
      zip.once('end', () => resolve(needed.size === 0))
      zip.on('entry', entry => {
        needed.delete(entry.fileName)
        zip.readEntry()
      })
      zip.readEntry()
    })
  })
}

async function hasWordStream(file) {
  const name = Buffer.from('WordDocument\0', 'utf16le')
  let offset = 0
  let tail = Buffer.alloc(0)
  for await (const chunk of createReadStream(file)) {
    const bytes = Buffer.concat([tail, chunk])
    for (let i = 0; i + 128 <= bytes.length; i += 128) {
      if (offset + i >= 512 && bytes[i + 66] === 2 && bytes.readUInt16LE(i + 64) === name.length &&
        bytes.subarray(i, i + name.length).equals(name)) return true
    }
    const complete = bytes.length - bytes.length % 128
    tail = bytes.subarray(complete)
    offset += complete
  }
  return false
}

let detector
async function validSignature(file, extension) {
  detector ||= import('file-type').catch(error => {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && error.message.includes("'file-type'")) return null
    throw error
  })
  const library = await detector
  if (library) {
    const detected = await library.fileTypeFromFile(file).catch(error => {
      if (error.code && error.code !== 'ERR_OUT_OF_RANGE') throw error
      return undefined
    })
    const compatible = { pdf: ['pdf'], doc: ['doc', 'cfb'], docx: ['docx', 'zip'] }
    if (detected && !compatible[extension]?.includes(detected.ext)) return false
  }
  const handle = await fs.open(file, 'r')
  const head = Buffer.alloc(8)
  try { await handle.read(head, 0, 8, 0) } finally { await handle.close() }
  if (extension === 'pdf') return /^%PDF-\d\.\d$/.test(head.toString('latin1'))
  if (extension === 'docx') return head.readUInt32LE() === 0x04034b50 && isDocx(file)
  return extension === 'doc' && head.toString('hex') === 'd0cf11e0a1b11ae1' && hasWordStream(file)
}

async function exists(file, size) {
  try {
    const info = await fs.lstat(file)
    return info.isFile() && (size === undefined || info.size === size)
  } catch (error) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}

async function stored(root, record) {
  const file = filePath(root, record.fileId, record.extension)
  return await exists(file, record.sizeBytes) && await exists(path.join(path.dirname(file), 'metadata.json'))
}

async function publish(root, staged, extension, mailId) {
  const { sha256, temp, sizeBytes } = staged
  const fileId = 'file_' + sha256
  const file = filePath(root, fileId, extension)
  const directory = path.dirname(file)
  await fs.mkdir(directory, { recursive: true })
  if ((await fs.lstat(directory)).isSymbolicLink()) throw new Error('Invalid storage directory')
  const metadata = path.join(directory, 'metadata.json')
  if (!await exists(metadata)) {
    const draft = path.join(root, '.tmp', randomUUID() + '.part')
    try {
      await fs.writeFile(draft, JSON.stringify({ fileId, mailId, sha256 }), { flag: 'wx' })
      await fs.rename(draft, metadata)
    } finally {
      await fs.rm(draft, { force: true })
    }
  }
  if (!await exists(file, sizeBytes)) await fs.rename(temp, file)
  return fileId
}

function storagePath(part) {
  if (!part?.fileId || !part.extension) return null
  return filePath('Storage', part.fileId, part.extension).split(path.sep).join('/')
}

module.exports = { storagePath, limit, documentInfo, filePath, prepareStorage, stage, validSignature, stored, publish }
