import { stats } from './dashboard.service.js'

function dashboardController(config) {
  return async (_req, res) => res.json(await stats(config))
}
export { dashboardController }
