import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function imapOptions(config) {
  return {
    host: config.imapHost, port: config.imapPort, secure: true,
    tls: { rejectUnauthorized: true },
    auth: { user: config.mailUser, pass: config.mailPassword },
  }
}

function loginError(error) {
  const code = String(error.serverResponseCode || error.code || '').toUpperCase()
  if (['LIMIT', 'CONNECTIONLIMIT', 'TOOMANYCONNECTIONS'].includes(code) ||
      /too many (?:concurrent |simultaneous |active |imap )*(?:connections|sessions)|(?:connection|session) limit|maximum (?:number of )?(?:allowed )?(?:imap )?(?:connections|sessions)/i
        .test([error.responseText, error.message].filter(Boolean).join(' '))) {
    return 'CONNECTION_LIMIT'
  }
  if (['UNAVAILABLE', 'SERVERBUG'].includes(code)) return 'INTERNAL'
  if (error.authenticationFailed || code === 'AUTHENTICATIONFAILED') return 'WRONG_CREDENTIALS'
  if (['NoConnection', 'ConnectionClosed', 'EPIPE', 'ENETDOWN', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ETIMEOUT'].includes(error.code)) {
    return 'OFFLINE'
  }
  return 'INTERNAL'
}

async function verifyLogin(config, Client = require('imapflow').ImapFlow) {
  const client = new Client({
    ...imapOptions(config),
    verifyOnly: true, includeMailboxes: false, logger: false,
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000
  })
  let failure
  client.on('error', error => { failure = loginError(error) })
  try {
    await client.connect()
    return failure || 'connected'
  } catch (error) {
    return failure || loginError(error)
  } finally {
    client.close()
  }
}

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
export { imapOptions, loginError, verifyLogin, createClient, resolveSentFolder, openFolder }
