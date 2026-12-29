import Attachment from './attachment.model.js'
import Email from '../mail/email.model.js'
import { accountId } from '../mailbox/mailbox.service.js'
import { fail } from '../../middlewares/api.js'
import { checkConnection } from '../status/status.service.js'
import { findPart, checkedPath } from './attachment.service.js'
import { fatal, saveAttachments, savePart } from './attachment-download.service.js'
import { stored } from './storage.service.js'
import { documentInfo, parts } from '../../utils/document-info.js'
import { createClient, openFolder, loginError } from '../mailbox/mailbox-imap.js'

async function withMailParts(config, services, mail, action) {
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
    const documents = parts(message.bodyStructure).filter(node => node.attachment).map(documentInfo).filter(Boolean)
    return await action(client, documents)
  } catch (error) {
    const code = loginError(client.connectionError || error)
    if (code !== 'INTERNAL') throw fail(code)
    throw error
  } finally {
    client.close()
  }
}

async function markMailDone(mail, partIds) {
  const complete = await Attachment.distinct('partId', {
    emailId: mail._id, downloadStatus: { $in: ['done', 'rejected'] }
  })
  if (partIds.every(id => complete.includes(id))) {
    await Email.updateOne({ _id: mail._id }, { $set: { processingStatus: 'done' }, $unset: { failureStage: 1 } })
  }
}

function retryDownload(config, services, mail, part) {
  return withMailParts(config, services, mail, async (client, documents) => {
    const required = documents.map(info => info.partId)
    if (!required.includes(part.partId)) throw fail('NOT_FOUND', 'Attachment no longer available')
    await savePart(client, mail, part, config)
    if (mail.failureStage !== 'mail') await markMailDone(mail, required)
    const saved = await Attachment.findById(part._id).lean()
    return { id: String(part._id), downloadStatus: saved.downloadStatus, extractionStatus: saved.extractionStatus }
  })
}

async function syncMailAttachments(config, services, id) {
  const mail = await Email.findOne({ _id: id, accountId: await accountId(config) }).select('-bodyText').lean()
  if (!mail) throw fail('NOT_FOUND')
  return withMailParts(config, services, mail, async (client, documents) => {
    try {
      await saveAttachments(client, mail, documents, { ...config, queue: undefined })
    } catch (error) {
      if (client.connectionError || client.usable === false || fatal(error)) throw client.connectionError || error
    }
    const required = documents.map(info => info.partId)
    const records = await Attachment.find({ emailId: mail._id, partId: { $in: required } }).lean()
    const available = []
    for (const record of records) {
      if (record.downloadStatus === 'done' && await stored(config.storagePath, record)) available.push(record)
    }
    const fileIds = new Set(available.map(record => record.fileId))
    for (const fileId of fileIds) await config.queue.reextract(fileId)
    const rejected = records.filter(record => record.downloadStatus === 'rejected').length
    const failed = required.length - available.length - rejected
    if (!failed && mail.failureStage === 'attachment') await markMailDone(mail, required)
    return { available: available.map(record => String(record._id)), queued: fileIds.size, rejected, failed }
  })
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
export { retry, syncMailAttachments }
