const fs = require('node:fs/promises')
const Attachment = require('./attachment.model')
const Email = require('../mail/email.model')
const { stage, validSignature, stored, publish } = require('./storage.service')
const { documentInfo } = require('../../utils/document-info')
const { loginError } = require('../mailbox/mailbox-imap')

function fatal(error) {
  return loginError(error) !== 'INTERNAL' || error.name?.startsWith('Mongo') ||
    ['ENOSPC', 'EDQUOT', 'MODULE_NOT_FOUND'].includes(error.code)
}

async function missingFiles(root, mails) {
  const ids = mails.filter(mail => mail.hasAttachments).map(mail => mail._id)
  const missing = new Map()
  if (!ids.length) return missing
  const records = await Attachment.find({ emailId: { $in: ids }, downloadStatus: 'done' }).lean()
  for (const record of records) {
    if (await stored(root, record)) continue
    const key = String(record.emailId)
    if (!missing.has(key)) missing.set(key, [])
    missing.get(key).push(record)
  }
  return missing
}

async function download(client, mail, record, root) {
  const { content } = await client.download(String(mail.uid), record.partId, { uid: true })
  const staged = await stage(root, content)
  try {
    const { sha256, sizeBytes } = staged
    if (record.sha256 && record.sha256 !== sha256) throw new Error('Attachment content changed')
    if (!await validSignature(staged.temp, record.extension)) {
      record.set({ downloadStatus: 'rejected', downloadError: 'Document signature does not match extension', sizeBytes })
      return
    }
    const first = await Attachment.findOne({ sha256, fileId: { $exists: true } }).sort({ createdAt: 1 }).lean()
    const source = first && await Email.findById(first.emailId).select('messageId').lean()
    const fileId = await publish(root, staged, record.extension, source?.messageId ?? mail.messageId)
    record.set({ fileId, sizeBytes, sha256, downloadStatus: 'done', downloadError: '',
      extractionStatus: first?.extractionStatus || 'not_extracted', extractionError: first?.extractionError })
  } finally {
    await fs.rm(staged.temp, { force: true })
  }
}

async function savePart(client, mail, info, config) {
  const root = config.storagePath
  const key = { emailId: mail._id, partId: info.partId }
  let record = await Attachment.findOne(key)
  if (record?.downloadStatus === 'rejected') return
  if (record?.downloadStatus === 'done' && await stored(root, record)) return
  record ||= new Attachment({ ...info, ...key })
  record.set({ uid: mail.uid, downloadStatus: 'pending', downloadError: '' })
  await record.save()
  try {
    await download(client, mail, record, root)
  } catch (error) {
    const rejected = error.code === 'TOO_LARGE'
    record.downloadStatus = rejected ? 'rejected' : 'failed'
    record.downloadError = rejected ? 'Exceeds 25 MB' :
      ['ENOSPC', 'EDQUOT'].includes(error.code) ? 'Disk full' : 'Attachment download failed'
    await record.save()
    if (!rejected) throw error
    return
  }
  await record.save()
  if (record.downloadStatus === 'done' && record.extractionStatus === 'not_extracted') {
    config.queue?.enqueue(record.fileId)
  }
}

async function saveAttachments(client, mail, nodes, config) {
  let failure
  for (const node of nodes) {
    const info = node.partId ? node : documentInfo(node)
    if (!info) continue
    try {
      await savePart(client, mail, info, config)
    } catch (error) {
      if (client.connectionError || fatal(error) || client.usable === false) throw client.connectionError || error
      failure = error
    }
  }
  if (failure) throw failure
}

async function repair(client, id, files, config) {
  const mail = await Email.findById(id)
  mail.processingStatus = 'pending'
  await mail.save()
  try {
    await saveAttachments(client, mail, files, config)
    mail.failureStage = undefined
    mail.processingStatus = 'done'
  } catch (error) {
    mail.failureStage = 'attachment'
    mail.processingStatus = 'failed'
    throw error
  } finally {
    await mail.save()
  }
}

module.exports = { savePart, missingFiles, saveAttachments, repair, fatal }
