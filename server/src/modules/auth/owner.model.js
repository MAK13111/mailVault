import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  slot: { type: String, required: true, unique: true, enum: ['owner'] },
  email: { type: String, required: true },
  salt: { type: String, required: true, select: false },
  passwordHash: { type: String, required: true, select: false },
})

export default mongoose.model('AppOwner', schema, 'app_owners')
