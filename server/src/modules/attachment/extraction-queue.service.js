const Attachment = require('./attachment.model')
const ExtractedContent = require('./extracted-content.model')
const { filePath } = require('./storage.service')
const { runReader, missingReader } = require('./extract')

function createQueue(config, reader = runReader) {
  const waiting = new Set()
  let running
  let stopped = false

  async function processFile(fileId) {
    const filter = { fileId, downloadStatus: 'done' }
    const record = await Attachment.findOne({ ...filter, extractionStatus: 'not_extracted' }).lean()
    if (!record) return
    let error = ''
    if (!await ExtractedContent.exists({ fileId })) {
      const failed = await Attachment.findOne({ ...filter, extractionStatus: 'failed' }).lean()
      if (failed) error = failed.extractionError || 'Extraction failed'
      else {
        const file = filePath(config.storagePath, fileId, record.extension)
        let response
        try {
          response = await reader({ file, extension: record.extension, ocrEnabled: config.ocrEnabled })
        } catch {
          response = { error: 'Document reader stopped unexpectedly' }
        }
        if (response.error) error = response.error
        else await ExtractedContent.updateOne({ fileId },
          { $setOnInsert: { fileId, ...response.result, extractedAt: new Date() } }, { upsert: true })
      }
    }
    await Attachment.updateMany(filter, {
      extractionStatus: error ? 'failed' : 'extracted', extractionError: error
    })
  }

  async function drain() {
    while (waiting.size && !stopped) {
      const fileId = waiting.values().next().value
      waiting.delete(fileId)
      try {
        await processFile(fileId)
      } catch {
        console.error('Extraction state could not be saved. Pending files will resume on recovery.')
      }
    }
  }

  function enqueue(fileId) {
    if (stopped) return
    waiting.add(fileId)
    if (!running) running = drain().finally(() => {
      running = undefined
      if (waiting.size && !stopped) enqueue(waiting.values().next().value)
    })
  }

  async function recover() {
    await Attachment.updateMany({
      downloadStatus: 'done', extractionStatus: 'failed', extractionError: missingReader
    }, { extractionStatus: 'not_extracted', extractionError: '' })
    const files = await Attachment.distinct('fileId', {
      downloadStatus: 'done', extractionStatus: 'not_extracted', fileId: { $type: 'string' }
    })
    for (const fileId of files) enqueue(fileId)
  }

  async function idle() {
    while (running) await running
  }

  async function stop() {
    stopped = true
    await idle()
  }

  return { enqueue, recover, idle, stop }
}

module.exports = { createQueue }
