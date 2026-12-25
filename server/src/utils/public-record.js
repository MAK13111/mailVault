function publicRecord(record) {
  const { _id, ...fields } = record
  delete fields.accountId
  delete fields.__v
  return { id: String(_id), ...fields }
}

module.exports = { publicRecord }
