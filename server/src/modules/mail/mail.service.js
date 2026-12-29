import Email from './email.model.js'
import { archiveAccounts } from '../mailbox/mailbox.service.js'
import { fail } from '../../middlewares/api.js'
import { publicRecord } from '../../utils/public-record.js'

function publicMail(mail) {
  const record = publicRecord(mail)
  delete record.bulkHeaders
  delete record.bulkHeadersNotFoundAt
  delete record.aiQueuedAt
  return { ...record, folder: mail.direction === 'sent' ? 'Sent' : 'INBOX', folderPath: mail.folder }
}

async function emails(config, { page, selected, filter }, attachmentRecords) {
  const folderCounts = { all: 0, inbox: 0, sent: 0 }
  const account = await archiveAccounts(config)
  if (!account) return { page, total: 0, items: [], folderCounts }
  const groups = await Email.aggregate([
    { $match: { accountId: account, ...filter } },
    { $group: { _id: '$direction', count: { $sum: 1 } } }
  ])
  for (const group of groups) {
    folderCounts[group._id === 'received' ? 'inbox' : 'sent'] += group.count
    folderCounts.all += group.count
  }
  if (selected !== 'all') filter.direction = selected === 'inbox' ? 'received' : 'sent'
  const rows = await Email.find({ ...filter, accountId: account })
    .select('subject fromEmail fromName receivedAt direction folder source_mail hasAttachments processingStatus wasUnread')
    .sort({ receivedAt: -1, _id: -1 }).skip((page - 1) * 25).limit(25).lean()
  const items = rows.map(row => ({ ...publicMail(row), wasUnread: row.wasUnread ?? null,
    fileCounts: { pdf: 0, doc: 0, docx: 0 } }))
  const counts = new Map(items.map(item => [item.id, item.fileCounts]))
  const files = await attachmentRecords.findDoneParts(rows.map(row => row._id))
  for (const file of files) {
    const types = counts.get(String(file.emailId))
    if (Object.hasOwn(types, file.extension)) types[file.extension]++
  }
  return { page, total: folderCounts[selected], items, folderCounts }
}

async function email(config, id, attachmentRecords) {
  const account = await archiveAccounts(config)
  const mail = account && await Email.findOne({ _id: id, accountId: account }).lean()
  if (!mail) throw fail('NOT_FOUND')
  const parts = await attachmentRecords.listParts(mail._id)
  return { ...publicMail(mail), references: mail.references ?? [], wasUnread: mail.wasUnread ?? null, attachments: parts.map(publicRecord) }
}
export { emails, email }
