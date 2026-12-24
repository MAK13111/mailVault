const { Schema, model } = require('mongoose')

const schema = new Schema({
  task: { type: String, enum: ['classify', 'analyze_resume'], required: true },
  emailId: { type: Schema.Types.ObjectId, ref: 'Email', required: true },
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
  createdAt: { type: Date, default: Date.now },
})

schema.index({ inputHash: 1, promptVersion: 1, status: 1 })
schema.index({ emailId: 1 })
schema.index({ createdAt: 1 })

module.exports = model('AiRequest', schema, 'ai_requests')
