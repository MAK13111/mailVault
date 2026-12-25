const { candidates, editCandidate, rankCandidates } = require('./candidate.service')

function candidateController(config) {
  return {
    async list(req, res) { res.json(await candidates(config, req.query)) },
    async edit(req, res) { res.json(await editCandidate(config, req.params.id, req.body)) },
    async rank(req, res) { res.json(await rankCandidates(config, req.body)) },
  }
}

module.exports = { candidateController }
