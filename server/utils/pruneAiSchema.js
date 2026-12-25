const mongoose = require('mongoose')

const retired = {
  mail_accounts: ['aiTrial', 'aiReanalysis'],
  emails: ['aiQueuedAt'],
  mail_analysis: ['aiRequestId', 'revision'],
  candidates: ['rating', 'ratingBreakdown', 'ratingReason', 'projectRelevance', 'candidateEmail',
    'phone', 'departmentReason', 'isUnreadable'],
}

async function pruneAiSchema(apply) {
  const db = mongoose.connection.db
  const counts = {}
  for (const [name, fields] of Object.entries(retired)) {
    const collection = db.collection(name)
    const filter = { $or: fields.map(field => ({ [field]: { $exists: true } })) }
    counts[name] = await collection.countDocuments(filter)
    if (apply && counts[name]) {
      await collection.updateMany(filter, { $unset: Object.fromEntries(fields.map(field => [field, ''])) })
      if (await collection.countDocuments(filter)) throw new Error('SCHEMA_PRUNE_INCOMPLETE')
    }
  }
  const candidates = db.collection('candidates')
  const indexes = await candidates.indexes().catch(error => {
    if (error.code === 26) return []
    throw error
  })
  const obsolete = indexes.find(index => index.name === 'departmentId_1_rating_-1' &&
    index.key.departmentId === 1 && index.key.rating === -1 && Object.keys(index.key).length === 2)
  if (apply && obsolete) await candidates.dropIndex(obsolete.name)
  return { applied: apply, documentsWithRetiredFields: counts, oldRatingIndexPresent: Boolean(obsolete) }
}

module.exports = { pruneAiSchema }
