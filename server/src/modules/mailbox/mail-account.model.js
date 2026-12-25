const { Schema, model } = require('mongoose')

const account = new Schema({
  email: { type: String, required: true, trim: true, lowercase: true },
  connectionStatus: { type: String, required: true, enum: ['connected', 'offline', 'wrong_credentials'] },
  imapHost: String, imapPort: Number,
  resumeScoring: {
    type: new Schema({ from: Date, until: Date, startedAt: Date, completedAt: Date }, { _id: false }),
    default: undefined,
  },
  lastCheckedAt: Date, createdAt: { type: Date, default: Date.now }
})
account.index({ email: 1, imapHost: 1, imapPort: 1 }, { unique: true })

module.exports = model('MailAccount', account, 'mail_accounts')
