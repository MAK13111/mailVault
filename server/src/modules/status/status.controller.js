import { checkConnection } from './status.service.js'
import { connectionErrors } from '../../constants/connection-errors.js'

function statusHandler(config, services) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    let code
    try {
      code = await checkConnection(config, services)
    } catch {
      code = 'INTERNAL'
    }
    if (code === 'connected') return res.json({ connectionStatus: code })
    if (!Object.hasOwn(connectionErrors, code)) code = 'INTERNAL'
    const [status, message] = connectionErrors[code]
    return res.status(status).json({ error: { code, message } })
  }
}
export { statusHandler }
