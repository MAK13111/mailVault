import mongoose from 'mongoose'

const { Schema, model } = mongoose

const schema = new Schema({
  task: { type: String, enum: ['analyze_resume_document', 'rank_resumes'], required: true },
  emailId: { type: Schema.Types.ObjectId, ref: 'Email', required() { return this.task !== 'rank_resumes' } },
  accountId: { type: Schema.Types.ObjectId, ref: 'MailAccount' },
  fileId: String,
  modelId: { type: String, required: true },
  providerName: String,
  promptVersion: { type: String, required: true },
  inputHash: { type: String, required: true },
  attempt: { type: Number, min: 1, required: true },
  status: { type: String, enum: ['success', 'invalid_output', 'rate_limited', 'error'], required: true },
  output: Schema.Types.Mixed,
  rawResponse: { type: String, select: false },
  inputTokens: Number,
  outputTokens: Number,
  latencyMs: Number,
  errorCode: String,
  AI_LIMIT_EXCEED: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
})

schema.index({ inputHash: 1, promptVersion: 1, status: 1 })
schema.index({ emailId: 1 })
schema.index({ createdAt: 1 })
schema.index({ createdAt: 1, AI_LIMIT_EXCEED: 1 }, { partialFilterExpression: { AI_LIMIT_EXCEED: true } })

export default model('AiRequest', schema, 'ai_requests')
