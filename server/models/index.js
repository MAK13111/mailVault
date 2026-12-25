const { Schema, model } = require('mongoose')

const required = type => ({ type, required: true })
const ref = name => ({ ...required(Schema.Types.ObjectId), ref: name })
const choice = (values, initial) => ({
  ...required(String), enum: values.split(' '), default: initial
})
const count = { type: Number, min: 0, default: 0 }
const job = new Schema({
  accountId: ref('MailAccount'), runId: required(String), folder: required(String), folderPath: String,
  uidValidity: String, dateFrom: Date, dateTo: Date,
  status: choice('running paused completed failed', 'running'),
  lastProcessedUid: Number, totalFound: count, processedCount: count, failedCount: count,
  errorMessage: String, startedAt: { type: Date, default: Date.now }, finishedAt: Date
})
job.index({ runId: 1 })
job.index({ accountId: 1, status: 1 })

module.exports = {
  AiRequest: require('./AiRequest'),
  Department: require('../src/modules/department/department.model'),
  MailAnalysis: require('./MailAnalysis'),
  Candidate: require('./Candidate'),
  ResumeDocument: require('./ResumeDocument'),
  MailAccount: require('../src/modules/mailbox/mail-account.model'),
  SyncJob: model('SyncJob', job, 'sync_jobs'),
  Email: require('../src/modules/mail/email.model'),
  Attachment: require('../src/modules/attachment/attachment.model'),
  ExtractedContent: require('../src/modules/attachment/extracted-content.model')
}
