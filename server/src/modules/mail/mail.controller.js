const { emails, email } = require('./mail.service')

function mailController(config) {
  return {
    async list(req, res) { res.json(await emails(config, req.query)) },
    async detail(req, res) { res.json(await email(config, req.params.id)) },
  }
}

module.exports = { mailController }
