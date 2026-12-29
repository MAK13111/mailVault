import { randomUUID } from 'node:crypto'
import { isResume } from '../../utils/resume-screen.js'
import Attachment from './attachment.model.js'
import ExtractedContent from './extracted-content.model.js'
import { filePath } from './storage.service.js'
import { runReader, missingReader } from './extract.js'

function createQueue(config, reader = runReader) {
  const waiting = new Set()
  let running
  let stopped = false

  async function processFile(fileId) {
    const filter = { fileId, downloadStatus: 'done' }
    const record = await Attachment.findOne({ ...filter, extractionStatus: 'not_extracted' })
      .select('+extractionRunId').sort({ extractionRunId: -1 }).lean()
    if (!record) return
    const runId = record.extractionRunId
    let error = ''
    if (runId || !await ExtractedContent.exists({ fileId })) {
      const failed = !runId && await Attachment.findOne({ ...filter, extractionStatus: 'failed' }).lean()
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
        else {
          const fields = { fileId, ...response.result, resumeEligible: isResume(response.result.text), extractedAt: new Date() }
          const update = runId
            ? { $set: fields, ...(fields.ocrConfidence === undefined && { $unset: { ocrConfidence: 1 } }) }
            : { $setOnInsert: fields }
          await ExtractedContent.updateOne({ fileId }, update, { upsert: true, runValidators: true })
        }
      }
    }
    // A newer request stays queued even if this reader finishes after it arrives.
    const unmarked = { extractionRunId: { $exists: false } }
    const generation = runId ? { $or: [unmarked, { extractionRunId: runId }] } : unmarked
    await Attachment.updateMany({ ...filter, ...generation }, {
      $set: { extractionStatus: error ? 'failed' : 'extracted', extractionError: error },
      $unset: { extractionRunId: 1 },
    })
  }

  async function reextract(fileId) {
    await Attachment.updateMany({ fileId, downloadStatus: 'done' }, {
      $set: { extractionRunId: randomUUID(), extractionStatus: 'not_extracted', extractionError: '' },
    })
    enqueue(fileId)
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

  return { enqueue, reextract, recover, idle, stop }
}
export { createQueue }
