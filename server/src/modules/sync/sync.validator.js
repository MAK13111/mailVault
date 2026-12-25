import { z } from 'zod'
import { parseRange } from '../../utils/dates.js'

export const invalidSyncInput = 'Invalid dates or run ID'

export const syncRange = z.unknown().transform((value, context) => {
  const dates = parseRange(value)
  if (dates) return dates
  context.addIssue({ code: 'custom', message: invalidSyncInput })
  return z.NEVER
})

export const syncRun = z.strictObject({
  runId: z.string().regex(/^run_[a-zA-Z0-9_-]{1,80}$/),
})
