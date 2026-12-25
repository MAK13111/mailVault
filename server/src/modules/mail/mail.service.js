const Email = require('./email.model')
const Attachment = require('../attachment/attachment.model')
const { accountId } = require('../mailbox/mailbox.service')
const { fail, pageOf } = require('../../../middleware/api')
const { parseRange } = require('../../../utils/dates')
const { publicRecord } = require('../../utils/public-record')

function publicMail(mail) {
  const record = publicRecord(mail)
  delete record.bulkHeaders
  delete record.bulkHeadersNotFoundAt
  delete record.aiQueuedAt
  return { ...record, folder: mail.direction === 'sent' ? 'Sent' : 'INBOX', folderPath: mail.folder }
}

function mailFilter(query) {
  const filter = {}
  if (query.from !== undefined || query.to !== undefined) {
    const range = parseRange({ from: query.from, to: query.to })
    if (!range) throw fail('INVALID_INPUT', 'Provide valid from and to dates')
    filter.receivedAt = { $gte: range.dateFrom, $lte: range.dateTo }
  }
  if (query.q !== undefined) {
    if (typeof query.q !== 'string') throw fail('INVALID_INPUT')
    const term = query.q.trim()
    if (term) {
      const escaped = term.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')
      const match = new RegExp(escaped, 'i')
      filter.$or = ['subject', 'fromName', 'fromEmail', 'messageId'].map(field => ({ [field]: match }))
    }
  }
  return filter
}

async function emails(config, query) {
  const page = pageOf(query, ['page', 'from', 'to', 'folder', 'q'])
  const folder = query.folder ?? 'all'
  if (typeof folder !== 'string' || !/^(all|inbox|sent)$/i.test(folder)) throw fail('INVALID_INPUT', 'Invalid folder')
  const filter = mailFilter(query)
  const folderCounts = { all: 0, inbox: 0, sent: 0 }
  const account = await accountId(config)
  if (!account) return { page, total: 0, items: [], folderCounts }
  const selected = folder.toLowerCase()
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
    .select('subject fromEmail fromName receivedAt direction folder hasAttachments processingStatus wasUnread')
    .sort({ receivedAt: -1, _id: -1 }).skip((page - 1) * 25).limit(25).lean()
  const items = rows.map(row => ({ ...publicMail(row), wasUnread: row.wasUnread ?? null,
    fileCounts: { pdf: 0, doc: 0, docx: 0 } }))
  const counts = new Map(items.map(item => [item.id, item.fileCounts]))
  const files = await Attachment.find({ emailId: { $in: rows.map(row => row._id) }, downloadStatus: 'done' })
    .select('emailId extension').lean()
  for (const file of files) {
    const types = counts.get(String(file.emailId))
    if (Object.hasOwn(types, file.extension)) types[file.extension]++
  }
  return { page, total: folderCounts[selected], items, folderCounts }
}

async function email(config, id) {
  const mail = await Email.findOne({ _id: id, accountId: await accountId(config) }).lean()
  if (!mail) throw fail('NOT_FOUND')
  const parts = await Attachment.find({ emailId: mail._id }).sort({ _id: 1 }).lean()
  return { ...publicMail(mail), references: mail.references ?? [], wasUnread: mail.wasUnread ?? null, attachments: parts.map(publicRecord) }
}

module.exports = { emails, email }
