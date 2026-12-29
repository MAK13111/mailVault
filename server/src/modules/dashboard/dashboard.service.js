import Email from '../mail/email.model.js'
import { accountId, archiveAccounts } from '../mailbox/mailbox.service.js'
import { kolkataDate } from '../../utils/dates.js'
import { storagePath } from '../attachment/storage.service.js'
import { analysisStats } from './dashboard-analysis.service.js'

function week(now) {
  return Array.from({ length: 7 }, (_, index) => ({
    date: kolkataDate(+now - (6 - index) * 86400000), mails: 0, files: 0
  }))
}

function attention(type, mail, part, mailbox) {
  const day = kolkataDate(mail.receivedAt)
  const retry = type === 'mail' ? { path: '/api/sync', body: { from: day, to: day }, ...(mailbox && { mailbox }) } :
    { path: '/api/attachments/' + part._id + '/retry', body: null }
  const reason = type === 'extraction' ? part.extractionError || 'Extraction failed' :
    part ? part.downloadError || 'Download failed' : 'Mail processing failed'
  return { type, emailId: String(mail._id), attachmentId: part ? String(part._id) : null,
    subject: mail.subject || '', originalName: part?.originalName || null,
    receivedAt: mail.receivedAt, reason, storagePath: storagePath(part), retry }
}

function failures(mail, items, mailbox) {
  const downloads = mail.parts.filter(part => part.downloadStatus === 'failed')
  if (mail.processingStatus === 'failed') {
    const causedByDownload = mail.failureStage !== 'mail' && downloads.length > 0
    if (causedByDownload && downloads.length === 1) {
      items.push(attention('mail', mail, downloads[0], mailbox))
      return
    }
    if (!causedByDownload) items.push(attention('mail', mail, null, mailbox))
  }
  for (const part of downloads) items.push(attention('download', mail, part))
}

function dashboardRows(account) {
  return Email.aggregate([
    { $match: { accountId: account } },
    { $project: { accountId: 1, direction: 1, subject: 1, receivedAt: 1, processingStatus: 1, failureStage: 1 } },
    { $lookup: { from: 'attachments', localField: '_id', foreignField: 'emailId', as: 'parts',
      pipeline: [{ $project: { fileId: 1, extension: 1, originalName: 1, downloadStatus: 1,
        downloadError: 1, extractionStatus: 1, extractionError: 1 } }] } },
    { $lookup: { from: 'extracted_contents', localField: 'parts.fileId', foreignField: 'fileId',
      as: 'methods', pipeline: [{ $project: { fileId: 1, method: 1 } }] } }
  ]).cursor({ batchSize: 500 })
}

async function stats(config, now = new Date()) {
  const account = await archiveAccounts(config)
  const result = {
    accountEmail: config.mailUser, savedMails: 0, folderCounts: { all: 0, inbox: 0, sent: 0 },
    records: 0, uniqueFiles: 0, duplicates: 0, extracted: 0,
    extraction: { direct: 0, ocr: 0, queued: 0, failed: 0 },
    perDay: week(now), failedItems: 0, needsAttention: []
  }
  if (!account) return { ...result, analysis: await analysisStats(config, account, now) }
  const mailboxIds = new Map(await Promise.all((config.archiveMailboxes || []).map(async mailbox =>
    [String(await accountId(mailbox.config)), mailbox.id])))
  const days = new Map(result.perDay.map(day => [day.date, day]))
  const seen = new Set()
  for await (const mail of dashboardRows(account)) {
    result.savedMails++
    result.folderCounts[mail.direction === 'received' ? 'inbox' : 'sent']++
    const day = days.get(kolkataDate(mail.receivedAt))
    if (day) day.mails++
    failures(mail, result.needsAttention, mailboxIds.get(String(mail.accountId)))
    for (const part of mail.parts) {
      if (part.downloadStatus !== 'done' || !part.fileId) continue
      result.records++
      if (day) day.files++
      if (seen.has(part.fileId)) continue
      seen.add(part.fileId)
      const content = mail.methods.find(row => row.fileId === part.fileId)
      if (content) result.extraction[content.method === 'ocr' ? 'ocr' : 'direct']++
      else if (part.extractionStatus === 'failed') {
        result.extraction.failed++
        result.needsAttention.push(attention('extraction', mail, part))
      } else result.extraction.queued++
    }
  }
  result.folderCounts.all = result.savedMails
  result.uniqueFiles = seen.size
  result.duplicates = result.records - seen.size
  result.extracted = result.extraction.direct + result.extraction.ocr
  result.needsAttention.sort((a, b) => b.receivedAt - a.receivedAt)
  result.failedItems = result.needsAttention.length
  result.analysis = await analysisStats(config, account, now)
  return result
}
export { stats }
