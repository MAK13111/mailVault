const { Schema, model } = require('mongoose')

const required = type => ({ type, required: true })
const ref = name => ({ ...required(Schema.Types.ObjectId), ref: name })
const choice = (values, initial) => ({
  ...required(String), enum: values.split(' '), default: initial
})
const count = { type: Number, min: 0, default: 0 }
const createdAt = { type: Date, default: Date.now }
const uid = { ...required(Number), min: 1, validate: Number.isSafeInteger }

const account = new Schema({
  email: { ...required(String), trim: true, lowercase: true },
  connectionStatus: choice('connected offline wrong_credentials'),
  imapHost: String, imapPort: Number,
  resumeScoring: {
    type: new Schema({ from: Date, until: Date, startedAt: Date, completedAt: Date }, { _id: false }),
    default: undefined,
  },
  lastCheckedAt: Date, createdAt
})
account.index({ email: 1, imapHost: 1, imapPort: 1 }, { unique: true })

const job = new Schema({
  accountId: ref('MailAccount'), runId: required(String), folder: required(String), folderPath: String,
  uidValidity: String, dateFrom: Date, dateTo: Date,
  status: choice('running paused completed failed', 'running'),
  lastProcessedUid: Number, totalFound: count, processedCount: count, failedCount: count,
  errorMessage: String, startedAt: { type: Date, default: Date.now }, finishedAt: Date
})
job.index({ runId: 1 })
job.index({ accountId: 1, status: 1 })

const email = new Schema({
  accountId: ref('MailAccount'), folder: required(String), uidValidity: required(String), uid,
  direction: choice('received sent'), messageId: { type: String, default: '' },
  inReplyTo: String, references: [String], fromName: String, fromEmail: String,
  toEmails: [String], ccEmails: [String], subject: { type: String, default: '' },
  bodyText: { type: String, default: '' }, receivedAt: required(Date),
  isBulk: Boolean,
  bulkHeaders: {
    type: new Schema({ listUnsubscribe: String, listId: String, precedence: String, autoSubmitted: String }, { _id: false }),
    default: undefined
  },
  bulkHeadersNotFoundAt: Date,
  wasUnread: Boolean, failureStage: { type: String, enum: ['mail', 'attachment'] },
  hasAttachments: { type: Boolean, default: false },
  processingStatus: choice('pending done failed', 'pending'), createdAt
})
email.index({ accountId: 1, folder: 1, uidValidity: 1, uid: 1 }, { unique: true })
email.index({ messageId: 1 })
email.index({ receivedAt: 1 })

const attachment = new Schema({
  fileId: String, emailId: ref('Email'), uid, partId: required(String),
  originalName: String, extension: String, mimeType: String,
  sizeBytes: { type: Number, min: 0 }, sha256: String,
  downloadStatus: choice('pending done failed rejected', 'pending'), downloadError: String,
  extractionStatus: choice('not_extracted extracted failed', 'not_extracted'),
  extractionError: String, createdAt
})
attachment.index({ emailId: 1, partId: 1 }, { unique: true })
attachment.index({ sha256: 1 })
attachment.index({ fileId: 1 })

const content = new Schema({
  fileId: required(String), text: { type: String, default: '' },
  method: choice('pdf_text ocr docx_text doc_text'),
  ocrConfidence: { type: Number, min: 0, max: 100 }, charCount: count,
  extractedAt: { type: Date, default: Date.now }
})
content.virtual('lowConfidence').get(function () {
  return this.method === 'ocr' && this.ocrConfidence != null && this.ocrConfidence < 50
})
content.set('toJSON', { virtuals: true })
content.index({ fileId: 1 }, { unique: true })

module.exports = {
  AiRequest: require('./AiRequest'),
  Department: require('../src/modules/department/department.model'),
  MailAnalysis: require('./MailAnalysis'),
  Candidate: require('./Candidate'),
  ResumeDocument: require('./ResumeDocument'),
  MailAccount: model('MailAccount', account, 'mail_accounts'),
  SyncJob: model('SyncJob', job, 'sync_jobs'),
  Email: model('Email', email, 'emails'),
  Attachment: model('Attachment', attachment, 'attachments'),
  ExtractedContent: model('ExtractedContent', content, 'extracted_contents')
}
