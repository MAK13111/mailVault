import test from 'node:test'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { Readable } from 'node:stream'
import { setTimeout } from 'node:timers'
import callbackFs from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { stage, prepareStorage, filePath, validSignature, limit, publish, stored } from '../src/modules/attachment/storage.service.js'
import { documentInfo, parts } from '../src/utils/document-info.js'

async function storage(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mail-check-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  await prepareStorage(root)
  return root
}

test('hash known bytes, enforce exact decoded size limit and clear abandoned downloads', async t => {
  const root = await storage(t)
  const result = await stage(root, Readable.from([Buffer.from('abc')]))
  assert.equal(result.sha256, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  const chunk = Buffer.alloc(1024 * 1024)
  const chunks = Array(25).fill(chunk)
  assert.equal((await stage(root, Readable.from(chunks))).sizeBytes, limit)
  await assert.rejects(stage(root, Readable.from([...chunks, Buffer.from('x')])), { code: 'TOO_LARGE' })
  await prepareStorage(root)
  assert.deepEqual(await fs.readdir(path.join(root, '.tmp')), [])
  assert.equal(parts({ type: 'application/pdf' })[0].attachment, true)
  assert.throws(() => filePath(root, '../other', 'pdf'))
  assert.equal(documentInfo({ type: 'image/jpeg', parameters: { name: 'test.jpg' } }), null)
})

test('an interrupted source leaves no temporary file when opening the destination is delayed', async t => {
  const root = await storage(t)
  const dir = path.join(root, '.tmp')
  const open = callbackFs.open
  let opened = false
  t.mock.method(callbackFs, 'open', (file, flags, mode, callback) => {
    setTimeout(() => open(file, flags, mode, (error, descriptor) => {
      opened = true
      callback(error, descriptor)
    }), 25)
  })
  async function* interrupted() {
    yield Buffer.from('partial download')
    throw Object.assign(new Error('Interrupted'), { code: 'EIO' })
  }
  await assert.rejects(stage(root, Readable.from(interrupted())), { code: 'EIO' })
  assert.equal(opened, true)
  assert.deepEqual(await fs.readdir(dir), [])
})

test('signature checks distinguish Word documents from unrelated OLE and ZIP files', async t => {
  const root = await storage(t)
  const file = path.join(root, 'test')
  const ole = Buffer.alloc(1024)
  ole.write('d0cf11e0a1b11ae1', 'hex')
  await fs.writeFile(file, ole)
  assert.equal(await validSignature(file, 'doc'), false)
  const name = Buffer.from('WordDocument\0', 'utf16le')
  name.copy(ole, 640)
  ole.writeUInt16LE(name.length, 704)
  ole[706] = 2
  await fs.writeFile(file, ole)
  assert.equal(await validSignature(file, 'doc'), true)
  assert.equal(await validSignature(file, 'docx'), false)
  await fs.writeFile(file, Buffer.from('504b0304', 'hex'))
  assert.equal(await validSignature(file, 'docx'), false)
  await fs.writeFile(file, zip(['[Content_Types].xml', 'xl/workbook.xml']))
  assert.equal(await validSignature(file, 'docx'), false)
  await fs.writeFile(file, zip(['[Content_Types].xml', 'word/document.xml']))
  assert.equal(await validSignature(file, 'docx'), true)
})

test('publishing a duplicate retains the original file and metadata', async t => {
  const root = await storage(t)
  const bytes = Buffer.from('%PDF-1.4\nsynthetic fixture')
  const first = await stage(root, Readable.from([bytes]))
  const fileId = await publish(root, first, 'pdf', 'first-fixture')
  const duplicate = await stage(root, Readable.from([bytes]))
  assert.equal(await publish(root, duplicate, 'pdf', 'duplicate-fixture'), fileId)
  assert.equal(await stored(root, { fileId, extension: 'pdf', sizeBytes: bytes.length }), true)
  const file = filePath(root, fileId, 'pdf')
  assert.deepEqual(await fs.readFile(file), bytes)
  const metadata = JSON.parse(await fs.readFile(path.join(path.dirname(file), 'metadata.json'), 'utf8'))
  assert.deepEqual(metadata, { fileId, mailId: 'first-fixture', sha256: first.sha256 })
})

function zip(names) {
  const data = [], directory = []
  let offset = 0
  for (const name of names) {
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(name.length, 26)
    data.push(header, Buffer.from(name))
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(offset, 42)
    directory.push(entry, Buffer.from(name))
    offset += header.length + name.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(names.length, 8)
  end.writeUInt16LE(names.length, 10)
  end.writeUInt32LE(Buffer.concat(directory).length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...data, ...directory, end])
}
