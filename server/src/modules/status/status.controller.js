const { checkConnection } = require('./status.service')
const { connectionErrors } = require('../../constants/connection-errors')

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

module.exports = { statusHandler }
