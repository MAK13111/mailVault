const fs = require('node:fs/promises')
const path = require('node:path')
const Email = require('../mail/email.model')
const Attachment = require('./attachment.model')
const ExtractedContent = require('./extracted-content.model')
const { accountId } = require('../mailbox/mailbox.service')
const { fail, pageOf } = require('../../middlewares/api')
const { publicRecord } = require('../../utils/public-record')
const { filePath, storagePath } = require('./storage.service')

const mailAttachmentRecords = {
  findDoneParts(emailIds) {
    return Attachment.find({ emailId: { $in: emailIds }, downloadStatus: 'done' })
      .select('emailId extension').lean()
  },
  listParts(emailId) {
    return Attachment.find({ emailId }).sort({ _id: 1 }).lean()
  },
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

module.exports = { attachments, attachment, findPart, checkedPath, rawFile, mailAttachmentRecords }
