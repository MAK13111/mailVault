import mongoose from 'mongoose'

const { Schema, model } = mongoose

const required = type => ({ type, required: true })
const ref = name => ({ ...required(Schema.Types.ObjectId), ref: name })
const choice = (values, initial) => ({
  ...required(String), enum: values.split(' '), default: initial
})
const createdAt = { type: Date, default: Date.now }
const uid = { ...required(Number), min: 1, validate: Number.isSafeInteger }

const email = new Schema({
  accountId: ref('MailAccount'), source_mail: { type: String, trim: true, lowercase: true },
  folder: required(String), uidValidity: required(String), uid,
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
  lastSyncRunId: { type: String, select: false },
  hasAttachments: { type: Boolean, default: false },
  processingStatus: choice('pending done failed', 'pending'), createdAt
})
email.index({ accountId: 1, folder: 1, uidValidity: 1, uid: 1 }, { unique: true })
email.index({ messageId: 1 })
email.index({ receivedAt: 1 })

export default model('Email', email, 'emails')
