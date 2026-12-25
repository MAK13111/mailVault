import { categorized, correctCategory } from './category.service.js'

function categoryController(config) {
  return {
    async list(req, res) { res.json(await categorized(config, req.validated.query)) },
    async correct(req, res) { res.json(await correctCategory(config, req.params.id, req.validated.body)) },
  }
}
export { categoryController }
