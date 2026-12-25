import mongoose from 'mongoose'

const { Schema, model } = mongoose

const schema = new Schema({
  name: { type: String, trim: true, required: true },
  defaultRole: { type: String, enum: ['robotics', 'mern', 'software'] },
  description: { type: String, default: '' },
  requiredSkills: { type: [String], default: [] },
  isActive: { type: Boolean, default: true },
  updatedAt: { type: Date, default: Date.now },
})

schema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } })

export default model('Department', schema, 'departments')
