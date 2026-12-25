const { attachments, attachment, rawFile } = require('./attachment.service')
const { retry } = require('./attachment-retry.service')
const { sendError } = require('../../../middleware/api')

function attachmentController(config, services, exclusive) {
  return {
    async list(req, res) { res.json(await attachments(config, req.query)) },
    async detail(req, res) { res.json(await attachment(config, req.params.id)) },
    file(req, res) { return rawFile(config, req.params.fileId, res) },
    async retry(req, res) {
      const result = await exclusive(() => retry(config, services, req.params.id))
      if (result.error) return sendError(res, result.error)
      res.status(202).json(result)
    },
  }
}

module.exports = { attachmentController }
