const fs = require('node:fs/promises')
const path = require('node:path')
const { MailAccount, Email, Attachment, ExtractedContent } = require('../models')
const { fail, pageOf } = require('../middleware/api')
const { parseRange } = require('../utils/dates')
const { filePath, storagePath } = require('../utils/storage')

function publicRecord(record) {
  const { _id, ...fields } = record
  delete fields.accountId
  delete fields.__v
  return { id: String(_id), ...fields }
}

function mailboxFilter(config) {
  return { email: config.mailUser, imapHost: config.imapHost ?? null, imapPort: config.imapPort ?? null }
}

function publicMail(mail) {
  const record = publicRecord(mail)
  delete record.bulkHeaders
  delete record.bulkHeadersNotFoundAt
  delete record.aiQueuedAt
  return { ...record, folder: mail.direction === 'sent' ? 'Sent' : 'INBOX', folderPath: mail.folder }
}

async function accountId(config) {
  const account = await MailAccount.findOne(mailboxFilter(config)).select('_id').lean()
  return account?._id || null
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

async function attachments(config, query) {
  const page = pageOf(query)
  const account = await accountId(config)
  if (!account) return { page, total: 0, items: [] }
  const [result] = await Email.aggregate([
    { $match: { accountId: account, hasAttachments: true } },
    { $project: { fromEmail: 1, receivedAt: 1 } },
    { $lookup: { from: 'attachments', localField: '_id', foreignField: 'emailId', as: 'part' } },
    { $unwind: '$part' },
    { $facet: {
      count: [{ $count: 'total' }],
      items: [
        { $sort: { receivedAt: -1, 'part._id': -1 } },
        { $skip: (page - 1) * 25 }, { $limit: 25 },
        { $project: { _id: 0, id: { $toString: '$part._id' }, fileId: '$part.fileId',
          emailId: '$part.emailId', originalName: '$part.originalName', extension: '$part.extension',
          from: '$fromEmail', receivedAt: 1, downloadStatus: '$part.downloadStatus',
          downloadError: '$part.downloadError', extractionStatus: '$part.extractionStatus',
          extractionError: '$part.extractionError' } }
      ]
    } }
  ])
  return { page, total: result.count[0]?.total || 0, items: result.items }
}

async function findPart(config, id) {
  const part = await Attachment.findById(id).lean()
  if (!part) throw fail('NOT_FOUND')
  const mail = await Email.findOne({ _id: part.emailId, accountId: await accountId(config) })
    .select('-bodyText').lean()
  if (!mail) throw fail('NOT_FOUND')
  return { part, mail }
}

async function attachment(config, id) {
  const { part, mail } = await findPart(config, id)
  const content = part.fileId && await ExtractedContent.findOne({ fileId: part.fileId })
  const related = part.fileId ? await Attachment.distinct('emailId', { fileId: part.fileId }) : []
  const mailCount = related.length ? await Email.countDocuments({ accountId: mail.accountId, _id: { $in: related } }) : 0
  return { ...publicRecord(part), storagePath: storagePath(part), sha256: part.sha256 ?? null, mailCount,
    from: mail.fromEmail, receivedAt: mail.receivedAt,
    method: content?.method ?? null, ocrConfidence: content?.ocrConfidence ?? null,
    lowConfidence: content?.lowConfidence ?? false, text: content?.text ?? '',
    charCount: content?.charCount ?? 0, extractedAt: content?.extractedAt ?? null }
}

async function checkedPath(root, part) {
  const file = filePath(root, part.fileId, part.extension)
  const dir = await fs.lstat(path.dirname(file))
  const stat = await fs.lstat(file)
  if (!dir.isDirectory() || !stat.isFile() || stat.size !== part.sizeBytes) throw fail('NOT_FOUND')
  return file
}

async function rawFile(config, fileId, res) {
  if (!/^file_[a-f0-9]{64}$/.test(fileId)) throw fail('INVALID_INPUT', 'Invalid file ID')
  const account = await accountId(config)
  const parts = await Attachment.find({ fileId, downloadStatus: 'done' }).select('emailId extension sizeBytes fileId').lean()
  if (!parts.length || !account || !await Email.exists({ accountId: account, _id: { $in: parts.map(p => p.emailId) } })) {
    throw fail('NOT_FOUND')
  }
  const file = await checkedPath(config.storagePath, parts[0])
  const disposition = parts[0].extension === 'doc' ? 'attachment' : 'inline'
  res.set('Content-Disposition', disposition + '; filename="' + path.basename(file) + '"')
  res.set('X-Content-Type-Options', 'nosniff')
  res.sendFile(file, { cacheControl: false, acceptRanges: false })
}

module.exports = { mailboxFilter, accountId, emails, email, attachments, attachment, findPart, checkedPath, rawFile }
