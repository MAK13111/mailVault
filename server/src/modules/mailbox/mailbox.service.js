import MailAccount from './mail-account.model.js'

function mailboxFilter(config) {
  return { email: config.mailUser, imapHost: config.imapHost ?? null, imapPort: config.imapPort ?? null }
}

async function accountId(config) {
  const account = await MailAccount.findOne(mailboxFilter(config)).select('_id').lean()
  return account?._id || null
}

async function archiveAccounts(config) {
  if (!config.archiveMailboxes) return accountId(config)
  const ids = await Promise.all(config.archiveMailboxes.map(mailbox => accountId(mailbox.config)))
  const found = ids.filter(Boolean)
  return found.length ? { $in: found } : null
}

async function ownerMailbox(config, ownerId) {
  if (!ownerId) return null
  const mailbox = await MailAccount.findById(ownerId).select('email imapHost imapPort').lean()
  return mailbox && config.archiveMailboxes.find(({ config: settings }) => {
    const scope = mailboxFilter(settings)
    return scope.email === mailbox.email && scope.imapHost === (mailbox.imapHost ?? null) &&
      scope.imapPort === (mailbox.imapPort ?? null)
  })
}

export { mailboxFilter, accountId, archiveAccounts, ownerMailbox }
