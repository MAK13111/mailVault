const { text } = require('node:stream/consumers')
const { documentInfo } = require('./storage')
const { imapOptions, loginError } = require('./imap')

function createClient(config, Client = require('imapflow').ImapFlow) {
  const client = new Client({
    ...imapOptions(config),
    logger: false, disableAutoIdle: true, connectionTimeout: 10000,
    greetingTimeout: 10000, socketTimeout: 60000
  })
  client.on('error', error => {
    if (loginError(error) === 'CONNECTION_LIMIT') client.connectionError = error
    client.close()
  })
  return client
}

async function resolveSentFolder(client, configuredPath) {
  const folders = (await client.list()).filter(folder => !folder.flags?.has('\\Noselect') && !folder.flags?.has('\\NonExistent'))
  const sent = folders.find(folder => folder.path.toUpperCase() !== 'INBOX' && (folder.flags?.has('\\Sent') ||
    (folder.specialUse === '\\Sent' && folder.specialUseSource === 'extension')))
  if (sent) return sent.path
  if (configuredPath && folders.some(folder => folder.path === configuredPath && folder.path.toUpperCase() !== 'INBOX')) return configuredPath
  const paths = folders.map(folder => folder.path).join(', ')
  const message = 'Set IMAP_SENT_FOLDER to a selectable Sent folder. Available folders: ' + (paths || 'none')
  throw Object.assign(new Error(message), { code: 'SENT_FOLDER_UNAVAILABLE' })
}

async function openFolder(client, folder) {
  const box = await client.mailboxOpen(folder, { readOnly: true })
  if (!box.readOnly || !box.uidValidity) throw new Error('Invalid read-only mailbox')
  return String(box.uidValidity)
}

function parts(node) {
  if (!node) return []
  if (node.disposition === 'attachment' || documentInfo(node) || node.parameters?.name || node.dispositionParameters?.filename) {
    return [{ ...node, attachment: true }]
  }
  return node.childNodes?.length ? node.childNodes.flatMap(parts) : [node]
}

async function readBody(client, uid, nodes) {
  const inline = nodes.filter(node => !node.attachment)
  const body = inline.find(node => node.type === 'text/plain') ||
    inline.find(node => node.type === 'text/html')
  if (!body) return ''
  const { content } = await client.download(String(uid), body.part || '1', { uid: true })
  const value = await text(content)
  return body.type === 'text/html' ? require('html-to-text').convert(value, { wordwrap: false }) : value
}

function messageReferences(headers) {
  const value = String(headers || '').replace(/\r?\n[ \t]+/g, ' ')
  const references = value.split(/\r?\n/).filter(line => /^references:/i.test(line))
  return [...new Set(references.flatMap(line => line.match(/<[^<>\s]+>/g) || []))]
}

function fields(message) {
  const envelope = message.envelope || {}
  const addresses = list => (list || []).map(item => item.address).filter(Boolean)
  return {
    messageId: envelope.messageId || '', inReplyTo: envelope.inReplyTo,
    references: messageReferences(message.headers), subject: envelope.subject || '',
    fromName: envelope.from?.[0]?.name || '', fromEmail: envelope.from?.[0]?.address || '',
    toEmails: addresses(envelope.to), ccEmails: addresses(envelope.cc),
    receivedAt: message.internalDate
  }
}

module.exports = { createClient, resolveSentFolder, openFolder, fields, parts, readBody }
