import Email from '../mail/email.model.js'
import Attachment from '../attachment/attachment.model.js'
import SyncJob from './sync-job.model.js'
import { bulkHeaderNames, bulkHeaderFields } from '../mail/bulk-headers.js'
import { searchRange, inRange } from '../../utils/dates.js'
import { openFolder, resolveSentFolder } from '../mailbox/mailbox-imap.js'
import { fields, readBody } from '../mail/mail-parser.js'
import { parts } from '../../utils/document-info.js'
import { missingFiles, saveAttachments, repair, fatal } from '../attachment/attachment-download.service.js'

async function candidates(client, job, identity, root) {
  const uids = await client.search(searchRange(job), { uid: true })
  if (!Array.isArray(uids)) throw new Error('Search failed')
  const rows = []
  for (let i = 0; i < uids.length; i += 50) {
    const batch = uids.slice(i, i + 50)
    const saved = await Email.find({ ...identity, uid: { $in: batch }, processingStatus: 'done' })
      .select('uid receivedAt hasAttachments +lastSyncRunId').lean()
    const missing = await missingFiles(root, saved.filter(mail => inRange(mail.receivedAt, job)))
    const done = new Set(saved.map(mail => mail.uid))
    for (const mail of saved) {
      if (!inRange(mail.receivedAt, job)) continue
      const files = missing.get(String(mail._id))
      rows.push({ uid: mail.uid, time: mail.receivedAt, done: !files, files, id: mail._id,
        completedInRun: !files && mail.lastSyncRunId === job.runId })
    }
    const remaining = batch.filter(uid => !done.has(uid))
    if (!remaining.length) continue
    const dates = await client.fetchAll(remaining.join(','), { uid: true, internalDate: true }, { uid: true })
    for (const row of dates) {
      if (inRange(row.internalDate, job)) rows.push({ uid: row.uid, time: row.internalDate })
    }
  }
  return rows.sort((a, b) => a.time - b.time || a.uid - b.uid)
}

async function saveMail(client, key, message, config, direction, runId) {
  const root = config.storagePath
  const data = fields(message)
  if (message.headers != null) Object.assign(data, bulkHeaderFields(message.headers))
  let mail = await Email.findOne(key)
  if (!mail) {
    const match = data.messageId ? { messageId: data.messageId } : {
      messageId: '', fromEmail: data.fromEmail, subject: data.subject, receivedAt: data.receivedAt
    }
    mail = await Email.findOne({ accountId: key.accountId, folder: key.folder,
      uidValidity: { $ne: key.uidValidity }, ...match })
    if (mail) {
      await Attachment.updateMany({ emailId: mail._id }, { uid: key.uid })
      mail.set({ ...key, source_mail: config.mailUser })
      await mail.save()
      if (mail.processingStatus === 'done') {
        const missing = await missingFiles(root, [mail])
        if (missing.size) await repair(client, mail._id, missing.get(mail.id), config)
        await Email.updateOne({ _id: mail._id }, { lastSyncRunId: runId })
        return mail.id
      }
    }
  }
  const nodes = parts(message.bodyStructure)
  const attachments = nodes.filter(node => node.attachment)
  mail ||= new Email(key)
  if (mail.wasUnread == null && message.flags instanceof Set) mail.wasUnread = !message.flags.has('\\Seen')
  mail.failureStage = undefined
  mail.set({ ...data, direction, source_mail: config.mailUser,
    hasAttachments: attachments.length > 0, processingStatus: 'pending' })
  await mail.save()
  let stage = 'mail'
  try {
    mail.bodyText = await readBody(client, key.uid, nodes)
    await mail.save()
    stage = 'attachment'
    await saveAttachments(client, mail, attachments, config)
  } catch (error) {
    mail.failureStage = stage
    mail.processingStatus = 'failed'
    await mail.save()
    throw error
  }
  mail.processingStatus = 'done'
  mail.lastSyncRunId = runId
  await mail.save()
  return mail.id
}

async function discoverFolder(client, job, config) {
  const sent = job.folder === 'Sent'
  if (sent && !job.folderPath) {
    job.folderPath = await resolveSentFolder(client, config.imapSentFolder)
    await job.save()
  }
  const folder = job.folderPath || job.folder
  const uidValidity = await openFolder(client, folder)
  const identity = { accountId: job.accountId, folder, uidValidity }
  const rows = await candidates(client, job, identity, config.storagePath)
  const pending = rows.filter(row => !row.done)
  const processedCount = rows.length - pending.length
  const newProcessed = rows.filter(row => row.completedInRun).length
  await SyncJob.updateOne({ _id: job._id }, {
    uidValidity, totalFound: rows.length, processedCount, failedCount: 0,
    newTotal: pending.length + newProcessed, newProcessed
  })
  return { identity, pending, processedCount, newProcessed }
}

async function syncFolder(client, job, plan, config, selectedFolder) {
  const { identity, pending } = plan
  const { folder, uidValidity } = identity
  if (pending.length && folder !== selectedFolder && await openFolder(client, folder) !== uidValidity) {
    throw new Error('Mailbox changed during sync discovery')
  }
  let { processedCount, newProcessed } = plan
  let failedCount = 0
  let mailFailure
  for (const row of pending) {
    try {
      if (row.files) {
        await repair(client, row.id, row.files, config)
        await Email.updateOne({ _id: row.id }, { lastSyncRunId: job.runId })
        config.aiQueue?.enqueue(row.id)
      }
      else {
        const message = await client.fetchOne(row.uid, {
          flags: true, envelope: true, internalDate: true, headers: ['references', ...bulkHeaderNames], bodyStructure: true
        }, { uid: true })
        if (!message) throw new Error('Mail disappeared')
        const direction = job.folder === 'Sent' ? 'sent' : 'received'
        const id = await saveMail(client, { ...identity, uid: row.uid }, message, config, direction, job.runId)
        config.aiQueue?.enqueue(id)
      }
    } catch (error) {
      if (client.connectionError || fatal(error) || client.usable === false) throw client.connectionError || error
      failedCount++
      mailFailure ||= error
    }
    processedCount++
    newProcessed++
    await SyncJob.updateOne({ _id: job._id }, { lastProcessedUid: row.uid, processedCount, newProcessed, failedCount })
  }
  if (client.connectionError) throw client.connectionError
  if (mailFailure) return mailFailure
  await SyncJob.updateOne({ _id: job._id }, { status: 'completed', finishedAt: new Date() })
}
export { discoverFolder, syncFolder }
