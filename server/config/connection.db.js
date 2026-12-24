const mongoose = require('mongoose')
const models = require('../models')

async function connectDatabase(uri, timeout = 10000) {
  try {
    await mongoose.connect(uri, {
      tls: true, serverSelectionTimeoutMS: timeout, bufferCommands: false
    })
    await Promise.all(Object.values(models).map(model => model.init()))
    const accounts = models.MailAccount.collection
    const indexes = await accounts.indexes()
    const current = indexes.some(index => index.unique &&
      JSON.stringify(index.key) === JSON.stringify({ email: 1, imapHost: 1, imapPort: 1 }))
    const legacy = indexes.find(index => index.name === 'email_1' && index.unique &&
      index.key.email === 1 && Object.keys(index.key).length === 1)
    if (current && legacy) {
      try { await accounts.dropIndex(legacy.name) } catch (error) {
        if (error.codeName !== 'IndexNotFound') throw error
      }
    }
  } catch {
    await mongoose.disconnect()
    throw new Error('DB_UNAVAILABLE')
  }
}

module.exports = { connectDatabase }
