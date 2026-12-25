import { z } from 'zod'
import { recordId } from '../../middlewares/api.js'

export const candidateEdit = z.strictObject({
  departmentId: recordId.nullable().optional(),
  isViewed: z.boolean().optional(),
}).refine(body => Object.keys(body).length > 0)

export const candidateRank = z.strictObject({
  role: z.string().max(1500).refine(value => Boolean(value.trim())),
})
