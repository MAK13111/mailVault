import { isEntrypoint } from '../utils/entrypoint.js'

export { createApp } from '../app.js'

if (isEntrypoint(import.meta.url)) void import('../server.js').then(({ startServer }) => startServer())
