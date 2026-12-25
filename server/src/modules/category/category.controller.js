const { categorized, correctCategory } = require('./category.service')

function categoryController(config) {
  return {
    async list(req, res) { res.json(await categorized(config, req.query)) },
    async correct(req, res) { res.json(await correctCategory(config, req.params.id, req.body)) },
  }
}

module.exports = { categoryController }
