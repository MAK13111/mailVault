import mongoose from 'mongoose'

const { Schema, model } = mongoose

const account = new Schema({
  email: { type: String, required: true, trim: true, lowercase: true },
  connectionStatus: { type: String, required: true, enum: ['connected', 'offline', 'wrong_credentials'] },
  imapHost: String, imapPort: Number,
  resumeScoring: {
    type: new Schema({ from: Date, until: Date, startedAt: Date, completedAt: Date }, { _id: false }),
    default: undefined,
  },
  resumeReanalysis: {
    type: new Schema({ id: String, startedAt: Date, completedAt: Date, total: Number, failed: Number }, { _id: false }),
    default: undefined,
  },
  lastCheckedAt: Date, createdAt: { type: Date, default: Date.now }
})
account.index({ email: 1, imapHost: 1, imapPort: 1 }, { unique: true })

export default model('MailAccount', account, 'mail_accounts')
