import { createApp as createApplication } from '../src/app.js'

// Feature fixtures exercise archive routes with an authorized caller.
export function createApp(origin, config, services) {
  return createApplication(origin, config, services, (_req, _res, next) => next())
}
