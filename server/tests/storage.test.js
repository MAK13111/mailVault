const test = require('node:test')
const assert = require('node:assert/strict')
const { Buffer } = require('node:buffer')
const { Readable } = require('node:stream')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { parts } = require('../src/modules/mail/mail-parser')
const { stage, prepareStorage, filePath, validSignature, limit, documentInfo } = require('../utils/storage')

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
