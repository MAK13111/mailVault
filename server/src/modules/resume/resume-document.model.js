import mongoose from 'mongoose'

const { Schema, model } = mongoose

const schema = new Schema({
  accountId: { type: Schema.Types.ObjectId, ref: 'MailAccount', required: true },
  fileId: { type: String, required: true },
  status: { type: String, enum: ['ignored', 'processing', 'done', 'failed'], required: true },
  error: String,
  aiRequestId: { type: Schema.Types.ObjectId, ref: 'AiRequest' },
  analyzedAt: Date,
  reanalysisId: String,
  reanalysisError: String,
  owner: String,
  leaseUntil: Date,
})

schema.index({ accountId: 1, fileId: 1 }, { unique: true })
export default model('ResumeDocument', schema, 'resume_documents')
