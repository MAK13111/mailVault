const { emails, email } = require('./mail.service')

function mailController(config, attachmentRecords) {
  return {
    async list(req, res) { res.json(await emails(config, req.query, attachmentRecords)) },
    async detail(req, res) { res.json(await email(config, req.params.id, attachmentRecords)) },
  }
}

module.exports = { mailController }
