const { Attachment, Email } = require('../models')
const { fail } = require('../middleware/api')
const { checkConnection } = require('../src/modules/status/status.service')
const { findPart, checkedPath } = require('../src/modules/attachment/attachment.service')
const { savePart } = require('../src/modules/attachment/attachment-download.service')
const { documentInfo } = require('../src/utils/document-info')
const { createClient, openFolder, loginError } = require('../src/modules/mailbox/mailbox-imap')
const { parts } = require('../src/modules/mail/mail-parser')

async function retryDownload(config, services, mail, part) {
  const status = await checkConnection(config, services)
  if (status !== 'connected') throw fail(status)
  const client = (services?.createClient || createClient)(config)
  try {
    await client.connect()
    if (await openFolder(client, mail.folder) !== mail.uidValidity) {
      throw fail('INVALID_INPUT', 'Mailbox IDs changed. Sync this date range before retrying.')
    }
    const message = await client.fetchOne(mail.uid, { bodyStructure: true }, { uid: true })
    if (!message) throw fail('NOT_FOUND', 'Mail no longer available')
    const required = parts(message.bodyStructure).filter(node => node.attachment)
      .map(documentInfo).filter(Boolean).map(info => info.partId)
    if (!required.includes(part.partId)) throw fail('NOT_FOUND', 'Attachment no longer available')
    await savePart(client, mail, part, config)
    const complete = await Attachment.distinct('partId', {
      emailId: mail._id, downloadStatus: { $in: ['done', 'rejected'] }
    })
    if (mail.failureStage !== 'mail' && required.every(id => complete.includes(id))) {
      await Email.updateOne({ _id: mail._id }, { $set: { processingStatus: 'done' }, $unset: { failureStage: 1 } })
    }
    const saved = await Attachment.findById(part._id).lean()
    return { id: String(part._id), downloadStatus: saved.downloadStatus, extractionStatus: saved.extractionStatus }
  } catch (error) {
    const code = loginError(client.connectionError || error)
    if (code !== 'INTERNAL') throw fail(code)
    throw error
  } finally {
    client.close()
  }
}

async function retry(config, services, id) {
  const { part, mail } = await findPart(config, id)
  if (part.downloadStatus === 'failed') return retryDownload(config, services, mail, part)
  if (part.downloadStatus !== 'done' || part.extractionStatus !== 'failed') {
    throw fail('INVALID_INPUT', 'Only failed downloads or extractions may be retried')
  }
  await checkedPath(config.storagePath, part)
  await Attachment.updateMany({ fileId: part.fileId, downloadStatus: 'done', extractionStatus: 'failed' },
    { extractionStatus: 'not_extracted', extractionError: '' })
  config.queue.enqueue(part.fileId)
  return { id, fileId: part.fileId, extractionStatus: 'not_extracted' }
}

module.exports = { retry }
