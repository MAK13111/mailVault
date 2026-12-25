import { fail, pageOf } from '../../middlewares/api.js'
import { option } from '../../utils/analysis-input.js'
import { categoryNames as categories } from './category.validator.js'

export function categoryQuery(query) {
  const page = pageOf(query, ['page', 'category', 'needsReview', 'q'])
  const category = option(query.category, categories)
  const review = query.needsReview
  if (review !== undefined && !['true', 'false'].includes(review)) throw fail('INVALID_INPUT')
  if (query.q !== undefined && typeof query.q !== 'string') throw fail('INVALID_INPUT')
  return { page, category, review, q: query.q }
}
