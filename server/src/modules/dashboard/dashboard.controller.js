const { stats } = require('./dashboard.service')

function dashboardController(config, analysisStats) {
  return async (_req, res) => res.json(await stats(config, analysisStats))
}

module.exports = { dashboardController }
