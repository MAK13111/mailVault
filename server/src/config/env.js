import path from 'node:path'

const serverRoot = path.resolve(import.meta.dirname, '..', '..')

function secondMailbox(env, primary) {
  const mailUser = env.MAIL_USER_2?.trim().toLowerCase()
  const mailPassword = env.MAIL_PASSWORD_2
  if (!mailUser && !mailPassword?.trim()) return undefined
  if (!mailUser || !mailPassword?.trim()) throw new Error('Set MAIL_USER_2 and MAIL_PASSWORD_2 together')
  if (mailUser === primary.mailUser) throw new Error('MAIL_USER_2 must be a different mailbox')
  const imapHost = env.IMAP_HOST_2?.trim().toLowerCase() || primary.imapHost
  const imapPort = env.IMAP_PORT_2?.trim() ? Number(env.IMAP_PORT_2) : primary.imapPort
  if (!Number.isInteger(imapPort) || imapPort < 1 || imapPort > 65535) throw new Error('Invalid IMAP_PORT_2')
  return { mailUser, mailPassword, imapHost, imapPort, imapSentFolder: env.IMAP_SENT_FOLDER_2 || '' }
}

function readConfig(env) {
  for (const key of ['MONGODB_URI', 'MAIL_USER', 'MAIL_PASSWORD', 'IMAP_HOST']) {
    if (!env[key]?.trim()) throw new Error('Missing ' + key)
  }
  const imapHost = env.IMAP_HOST.trim().toLowerCase()
  const imapPort = Number(env.IMAP_PORT ?? 993)
  if (!Number.isInteger(imapPort) || imapPort < 1 || imapPort > 65535) throw new Error('Invalid IMAP_PORT')
  const host = env.HOST?.trim() || '127.0.0.1'
  const port = Number(env.PORT ?? 5000)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
  const origin = env.FRONTEND_ORIGIN ?? 'http://127.0.0.1:5173'
  if (!/^https?:\/\//.test(origin) || new URL(origin).origin !== origin) {
    throw new Error('Invalid FRONTEND_ORIGIN')
  }
  function flag(key, fallback = 'true') {
    const value = env[key] ?? fallback
    if (!['true', 'false'].includes(value)) throw new Error('Invalid ' + key)
    return value === 'true'
  }
  const aiDailyLimit = Number(env.AI_DAILY_LIMIT ?? 1000)
  if (!Number.isInteger(aiDailyLimit) || aiDailyLimit < 1 || aiDailyLimit > 1000) throw new Error('Invalid AI_DAILY_LIMIT')
  const mailbox = { mailUser: env.MAIL_USER.trim().toLowerCase(), mailPassword: env.MAIL_PASSWORD,
    imapHost, imapPort, imapSentFolder: env.IMAP_SENT_FOLDER || '' }
  return {
    aiEnabled: flag('AI_ENABLED', 'false'), aiBackfillApproved: flag('AI_BACKFILL_APPROVED', 'false'), aiDailyLimit, openRouterApiKey: env.OPENROUTER_API_KEY?.trim() || '',
    resumeIndustries: env.RESUME_INDUSTRIES?.trim() || '',
    host, port, origin, mongoUri: env.MONGODB_URI.trim(),
    ...mailbox, secondaryMailbox: secondMailbox(env, mailbox),
    storagePath: path.resolve(serverRoot, env.STORAGE_PATH || 'Storage'),
    ocrEnabled: flag('OCR_ENABLED'), syncSentEnabled: flag('SYNC_SENT_ENABLED')
  }
}
export { readConfig, serverRoot }
