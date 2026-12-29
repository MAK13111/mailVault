import mongoose from 'mongoose'

const schema = new mongoose.Schema({
  _id: String,
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'AppOwner', required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
})

export default mongoose.model('AppSession', schema, 'app_sessions')
