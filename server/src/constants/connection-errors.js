const connectionErrors = {
  OFFLINE: [503, 'Offline'],
  DB_UNAVAILABLE: [503, 'Database unavailable'],
  WRONG_CREDENTIALS: [401, 'Check mailbox address and password'],
  CONNECTION_LIMIT: [429, 'IMAP connection limit reached'],
  INTERNAL: [500, 'Unable to verify mail connection']
}

module.exports = { connectionErrors }
