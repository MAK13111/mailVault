import { attachments, attachment, rawFile, findPart } from './attachment.service.js'
import { retry, syncMailAttachments } from './attachment-retry.service.js'
import { fail, sendError } from '../../middlewares/api.js'
import Email from '../mail/email.model.js'
import { ownerMailbox } from '../mailbox/mailbox.service.js'

function attachmentController(config, services, exclusive) {
  async function perform(req, res, action, emailScoped) {
    const id = req.params.id
    let mailbox = { config, sync: { exclusive } }
    if (config.archiveMailboxes) {
      const mail = emailScoped ? await Email.findById(id).select('accountId').lean() : (await findPart(config, id)).mail
      mailbox = await ownerMailbox(config, mail?.accountId)
      if (!mailbox) throw fail('NOT_FOUND')
    }
    const result = await mailbox.sync.exclusive(() => action(mailbox.config, services, id))
    if (result.error) return sendError(res, result.error)
    res.status(202).json(result)
  }

  return {
    async list(req, res) { res.json(await attachments(config, req.validated.query)) },
    async detail(req, res) { res.json(await attachment(config, req.params.id)) },
    file(req, res) { return rawFile(config, req.validated.params.fileId, res) },
    retry(req, res) { return perform(req, res, retry, false) },
    syncMail(req, res) { return perform(req, res, syncMailAttachments, true) },
  }
}
export { attachmentController }
