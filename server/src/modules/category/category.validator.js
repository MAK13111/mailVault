import { z } from 'zod'

export const categoryNames = ['resume', 'others']
export const categoryEdit = z.strictObject({ category: z.enum(categoryNames) })
