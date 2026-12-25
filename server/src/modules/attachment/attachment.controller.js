const { attachments, attachment, rawFile } = require('./attachment.service')

function attachmentController(config) {
  return {
    async list(req, res) { res.json(await attachments(config, req.query)) },
    async detail(req, res) { res.json(await attachment(config, req.params.id)) },
    file(req, res) { return rawFile(config, req.params.fileId, res) },
  }
}

module.exports = { attachmentController }
