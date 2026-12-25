import mongoose from 'mongoose'

const { Schema, model } = mongoose

const score = { type: Number, required: true, min: 1, max: 100, validate: Number.isInteger }
const section = new Schema({
  score,
  reason: { type: String, required: true },
  items: [String],
}, { _id: false })
const profile = new Schema({
  overallScore: score,
  sections: {
    skills: { type: section, required: true },
    strengths: { type: section, required: true },
    experience: { type: section, required: true },
    projects: { type: section, required: true },
    industryRelevance: { type: section, required: true },
  },
}, { _id: false })

const schema = new Schema({
  analysisVersion: String,
  resumeProfile: profile,
  sourceKey: { type: String, required: true },
  emailIds: [{ type: Schema.Types.ObjectId, ref: 'Email' }],
  fileId: String,
  name: String,
  skills: [String],
  experienceYears: { type: Number, min: 0 },
  departmentId: { type: Schema.Types.ObjectId, ref: 'Department' },
  departmentSource: { type: String, enum: ['ai', 'user'] },
  workMode: { type: String, enum: ['onsite', 'hybrid', 'remote', 'not_stated'], default: 'not_stated' },
  workLocation: String,
  fieldWork: { type: String, enum: ['yes', 'no', 'not_stated'], default: 'not_stated' },
  priority: { type: String, enum: ['view_first', 'worth_a_look', 'low', 'not_rated'], default: 'not_rated' },
  isViewed: { type: Boolean, default: false },
  receivedAt: Date,
  ratedAt: Date,
})

schema.index({ sourceKey: 1 }, { unique: true })
schema.index({ departmentId: 1, 'resumeProfile.overallScore': -1 })
schema.index({ priority: 1 })

export default model('Candidate', schema, 'candidates')
