import { checkConnection } from './status.service.js'
import { connectionErrors } from '../../constants/connection-errors.js'

function statusHandler(config, services) {
  const probe = mailbox => checkConnection(mailbox, services).catch(() => 'INTERNAL')
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const states = await Promise.all((config.archiveMailboxes || [{ config }]).map(mailbox => probe(mailbox.config)))
    let code = states.includes('connected') ? 'connected' : states[0]
    if (code === 'connected') return res.json({ connectionStatus: code })
    if (!Object.hasOwn(connectionErrors, code)) code = 'INTERNAL'
    const [status, message] = connectionErrors[code]
    return res.status(status).json({ error: { code, message } })
  }
}
export { statusHandler }
