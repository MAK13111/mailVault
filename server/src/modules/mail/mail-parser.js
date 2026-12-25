const { text } = require('node:stream/consumers')
const { documentInfo } = require('../../utils/document-info')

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

module.exports = { fields, parts, readBody }
