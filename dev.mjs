import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const clientDir = fileURLToPath(new URL('./client/', import.meta.url))
const serverDir = fileURLToPath(new URL('./server/', import.meta.url))
const clientRequire = createRequire(new URL('./client/package.json', import.meta.url))

let frontend
let backend
let stopping = false

async function stop(exitCode = 0) {
  if (stopping) return
  stopping = true
  process.exitCode = exitCode
  backend?.kill()
  await frontend?.close()
}

process.once('SIGINT', () => { void stop() })
process.once('SIGTERM', () => { void stop() })

try {
  const { createServer } = await import(pathToFileURL(clientRequire.resolve('vite')))
  frontend = await createServer({ root: clientDir })
  if (!stopping) {
    await frontend.listen()
    if (!stopping) {
      frontend.printUrls()
      console.log('Starting backend...')
      backend = spawn(process.execPath, ['src/scripts/server.js'], { cwd: serverDir, stdio: 'inherit' })
      backend.once('error', error => {
        console.error('Could not start the backend:', error.message)
        void stop(1)
      })
      backend.once('exit', (code, signal) => {
        if (!stopping && (code || signal)) console.error('Backend stopped during development.')
        void stop(code ?? (signal ? 1 : 0))
      })
    }
  }
  if (stopping) await frontend.close()
} catch (error) {
  console.error('Could not start development services:', error.message)
  await stop(1)
}
