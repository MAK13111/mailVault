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

module.exports = { imapOptions, verifyLogin, loginError }

