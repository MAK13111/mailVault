import MailAccount from './mail-account.model.js'

function mailboxFilter(config) {
  return { email: config.mailUser, imapHost: config.imapHost ?? null, imapPort: config.imapPort ?? null }
}

async function accountId(config) {
  const account = await MailAccount.findOne(mailboxFilter(config)).select('_id').lean()
  return account?._id || null
}
export { mailboxFilter, accountId }
