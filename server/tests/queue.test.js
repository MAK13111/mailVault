const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server-core')
const { Attachment, ExtractedContent } = require('../src/config/models')
const { createQueue } = require('../src/modules/attachment/extraction-queue.service')

test('recover pending downloads once per file, share results, continue after failure and repair interrupted writes', async t => {
  const db = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } })
  t.after(async () => { await mongoose.disconnect(); await db.stop() })
  await mongoose.connect(db.getUri())
  await Promise.all([Attachment.init(), ExtractedContent.init()])
  const ids = ['a','b','c','d'].map(letter => 'file_' + letter.repeat(64))
  function record(fileId, downloadStatus = 'done') {
    return { fileId, downloadStatus, uid: 1, emailId: new mongoose.Types.ObjectId(), partId: '1', extension: 'pdf' }
  }
  await Attachment.insertMany([record(ids[0]), record(ids[0]), record(ids[1]), record(ids[1]),
    record(ids[2]), record(ids[3], 'rejected')])
  const result = { text: 'resume', charCount: 6, method: 'ocr', ocrConfidence: 42 }
  await ExtractedContent.create({ fileId: ids[2], ...result })
  const calls = []
  let active = 0
  const queue = createQueue({ storagePath: 'Storage', ocrEnabled: true }, async ({ file }) => {
    active++
    calls.push(file)
    assert.equal(active, 1)
    if (file.includes(ids[0])) {
      await Attachment.create(record(ids[0]))
      queue.enqueue(ids[0])
    }
    active--
    return file.includes(ids[1]) ? { error: 'Password-protected document' } : { result }
  })
  await queue.recover()
  await queue.idle()
  assert.equal(calls.length, 2)
  assert.equal(await ExtractedContent.countDocuments(), 2)
  assert.equal(await Attachment.countDocuments({ extractionStatus: 'extracted' }), 4)
  assert.equal(await Attachment.countDocuments({ extractionStatus: 'failed', extractionError: 'Password-protected document' }), 2)
  assert.equal((await ExtractedContent.findOne({ fileId: ids[0] })).lowConfidence, true)
  await queue.recover()
  await queue.stop()
  assert.equal(calls.length, 2)
  await Attachment.updateMany({ fileId: ids[1] }, { extractionError: require('../src/modules/attachment/extract').missingReader })
  const restored = createQueue({ storagePath: 'Storage' }, async () => ({ result }))
  await restored.recover()
  await restored.idle()
  assert.equal(await Attachment.countDocuments({ extractionStatus: 'extracted' }), 6)
  await restored.stop()
})
