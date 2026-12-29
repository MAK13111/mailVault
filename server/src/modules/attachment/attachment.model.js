import mongoose from 'mongoose'

const { Schema, model } = mongoose

const required = type => ({ type, required: true })
const ref = name => ({ ...required(Schema.Types.ObjectId), ref: name })
const choice = (values, initial) => ({
  ...required(String), enum: values.split(' '), default: initial
})
const createdAt = { type: Date, default: Date.now }
const uid = { ...required(Number), min: 1, validate: Number.isSafeInteger }

const attachment = new Schema({
  fileId: String, emailId: ref('Email'), uid, partId: required(String),
  originalName: String, extension: String, mimeType: String,
  sizeBytes: { type: Number, min: 0 }, sha256: String,
  downloadStatus: choice('pending done failed rejected', 'pending'), downloadError: String,
  extractionStatus: choice('not_extracted extracted failed', 'not_extracted'),
  extractionError: String, extractionRunId: { type: String, select: false }, createdAt
})
attachment.index({ emailId: 1, partId: 1 }, { unique: true })
attachment.index({ sha256: 1 })
attachment.index({ fileId: 1 })

export default model('Attachment', attachment, 'attachments')
