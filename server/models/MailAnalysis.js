const { Schema, model } = require('mongoose')

const schema = new Schema({
  emailId: { type: Schema.Types.ObjectId, ref: 'Email', required: true },
  status: { type: String, enum: ['pending', 'done', 'failed'], default: 'pending' },
  category: { type: String, enum: ['resume', 'others'] },
  categorySource: { type: String, enum: ['rule', 'ai', 'user'] },
  confidence: { type: Number, min: 0, max: 1 },
  needsReview: { type: Boolean, default: false },
  reason: String,
  error: String,
  analysisVersion: String,
  analyzedFiles: [String],
  screenedFiles: [String],
  analyzedAt: Date,
})

schema.index({ emailId: 1 }, { unique: true })
schema.index({ category: 1 })
schema.index({ status: 1 })

module.exports = model('MailAnalysis', schema, 'mail_analysis')
