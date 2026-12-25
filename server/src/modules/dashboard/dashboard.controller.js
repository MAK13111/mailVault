const { stats } = require('./dashboard.service')

function dashboardController(config) {
  return async (_req, res) => res.json(await stats(config))
}

module.exports = { dashboardController }
