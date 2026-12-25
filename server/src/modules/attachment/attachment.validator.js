import { z } from 'zod'

export const storedFileParam = z.strictObject({ fileId: z.string().regex(/^file_[a-f0-9]{64}$/) })
