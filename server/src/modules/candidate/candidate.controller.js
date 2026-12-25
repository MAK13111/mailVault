import { findCandidates, editCandidate, rankCandidates } from './candidate.service.js'

function candidateController(config) {
  return {
    async list(req, res) { res.json(await findCandidates(config, req.validated.query)) },
    async edit(req, res) { res.json(await editCandidate(config, req.params.id, req.validated.body)) },
    async rank(req, res) { res.json(await rankCandidates(config, req.validated.body)) },
  }
}
export { candidateController }
