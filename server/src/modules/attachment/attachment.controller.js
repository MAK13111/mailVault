import { attachments, attachment, rawFile } from './attachment.service.js'
import { retry } from './attachment-retry.service.js'
import { sendError } from '../../middlewares/api.js'

function attachmentController(config, services, exclusive) {
  return {
    async list(req, res) { res.json(await attachments(config, req.validated.query)) },
    async detail(req, res) { res.json(await attachment(config, req.params.id)) },
    file(req, res) { return rawFile(config, req.validated.params.fileId, res) },
    async retry(req, res) {
      const result = await exclusive(() => retry(config, services, req.params.id))
      if (result.error) return sendError(res, result.error)
      res.status(202).json(result)
    },
  }
}
export { attachmentController }
