const { Email } = require('../models')
const { accountId } = require('../src/modules/mailbox/mailbox.service')
const { createClient, openFolder } = require('../src/modules/mailbox/mailbox-imap')
const { bulkHeaderNames, bulkHeaderFields } = require('./bulkHeaders')

const batchSize = 50
const query = { uid: true, headers: bulkHeaderNames }
const uidOptions = { uid: true }
const pendingHeaders = { bulkHeaders: { $exists: false } }

async function fetchHeaders(client, uids) {
  if (!uids.length) return new Map()
  const rows = await client.fetchAll([...new Set(uids)].join(','), query, uidOptions)
  return new Map(rows.map(row => {
    if (row.headers == null) throw new Error('Header response missing')
    return [row.uid, bulkHeaderFields(row.headers)]
  }))
}

async function findByMessageId(client, unmatched, found) {
  const matches = new Map()
  for (const mail of unmatched) {
    if (!mail.messageId || found.has(mail.id)) continue
    const ids = await client.search({ header: { 'message-id': mail.messageId } }, uidOptions)
    if (!Array.isArray(ids)) throw new Error('Message-ID search failed')
    if (ids.length === 1) matches.set(mail.id, ids[0])
  }
  const headers = await fetchHeaders(client, [...matches.values()])
  for (const [id, uid] of matches) {
    if (headers.has(uid)) found.set(id, headers.get(uid))
  }
}

async function matchBatch(client, folder, folders, batch) {
  const found = new Map()
  if (folders.includes(folder)) {
    const validity = await openFolder(client, folder)
    const matching = batch.filter(mail => mail.uidValidity === validity)
    const headers = await fetchHeaders(client, matching.map(mail => mail.uid))
    for (const mail of matching) {
      if (headers.has(mail.uid)) found.set(mail.id, headers.get(mail.uid))
    }
    await findByMessageId(client, batch, found)
  }
  for (const other of folders) {
    if (other === folder || !batch.some(mail => mail.messageId && !found.has(mail.id))) continue
    await openFolder(client, other)
    await findByMessageId(client, batch, found)
  }
  return found
}

async function backfillHeaders(config, connect = createClient) {
  const account = await accountId(config)
  const counts = { headersFetched: 0, notFound: 0, bulk: 0 }
  if (!account) return counts
  const filter = { accountId: account, ...pendingHeaders }
  const savedFolders = await Email.distinct('folder', filter)
  if (!savedFolders.length) return counts

  const client = connect(config)
  try {
    await client.connect()
    const folders = (await client.list()).filter(box =>
      !box.flags?.has('\\Noselect') && !box.flags?.has('\\NonExistent')).map(box => box.path)
    for (const folder of savedFolders) {
      let lastId
      for (;;) {
        const rows = await Email.find({ ...filter, folder, ...(lastId ? { _id: { $gt: lastId } } : {}) })
          .select('uid uidValidity messageId').sort({ _id: 1 }).limit(batchSize)
        if (!rows.length) break
        const found = await matchBatch(client, folder, folders, rows)
        for (const mail of rows) {
          const fields = found.get(mail.id)
          if (fields) {
            const updated = await Email.updateOne({ accountId: account, _id: mail._id, ...pendingHeaders },
              { $set: fields, $unset: { bulkHeadersNotFoundAt: '' } })
            counts.headersFetched += updated.modifiedCount
            if (fields.isBulk) counts.bulk += updated.modifiedCount
          } else {
            await Email.updateOne({ accountId: account, _id: mail._id, ...pendingHeaders },
              { $set: { bulkHeadersNotFoundAt: new Date() }, $unset: { isBulk: '' } })
            counts.notFound++
          }
        }
        lastId = rows.at(-1)._id
      }
    }
    return counts
  } catch (error) {
    error.backfillCounts = counts
    throw error
  } finally {
    client.close()
  }
}

module.exports = { backfillHeaders, matchBatch }
