const net = require('node:net')

function isReachable({ imapHost: host, imapPort: port }, connect = net.createConnection) {
  return new Promise(resolve => {
    const socket = connect({ host, port })
    function finish(online) {
      socket.destroy()
      resolve(online)
    }
    socket.once('error', () => finish(false))
    socket.once('connect', () => finish(true))
    socket.setTimeout(5000, () => finish(false))
  })
}

module.exports = { isReachable }
