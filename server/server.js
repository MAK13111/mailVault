import { isEntrypoint } from './src/utils/entrypoint.js'

export { createApp } from './src/app.js'

if (isEntrypoint(import.meta.url)) void import('./src/server.js').then(({ startServer }) => startServer())
