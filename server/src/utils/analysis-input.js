import { fail } from '../middlewares/api.js'

function option(value, valid) {
  if (value === undefined || value === 'all') return
  if (!valid.includes(value)) throw fail('INVALID_INPUT')
  return value
}

async function pageResults(model, stages, order, page, format) {
  const [result] = await model.aggregate([...stages, { $facet: {
    count: [{ $count: 'total' }],
    items: [{ $sort: order }, { $skip: (page - 1) * 25 }, { $limit: 25 }],
  } }])
  return { page, total: result?.count[0]?.total || 0, items: (result?.items || []).map(format) }
}
export { option, pageResults }
