import { emails, email } from './mail.service.js'

function mailController(config, attachmentRecords) {
  return {
    async list(req, res) { res.json(await emails(config, req.validated.query, attachmentRecords)) },
    async detail(req, res) { res.json(await email(config, req.params.id, attachmentRecords)) },
  }
}
export { mailController }
