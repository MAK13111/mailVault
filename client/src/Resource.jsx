import { useEffect, useState } from 'react'
import { request } from './attachmentApi'
import { retryDelay } from './connection'

const temporaryFailures = new Set([500, 502, 503, 504, 507])

export function useResource(path, revision = 0, mailbox) {
  const [result, setResult] = useState({})
  const [attempt, setAttempt] = useState(0)
  const key = path + ':' + revision + ':' + attempt + ':' + mailbox
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const { signal } = controller
    let retries = 0
    let timer
    async function load() {
      try {
        const data = await request(path, { signal, mailbox })
        if (!signal.aborted) setResult({ key, path, mailbox, data })
      } catch (error) {
        if (signal.aborted) return
        const retrying = temporaryFailures.has(error.status) || error instanceof TypeError
        setResult({ key, path, error, retrying })
        if (retrying) timer = setTimeout(load, retryDelay(retries++))
      }
    }
    void load()
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [key, path, mailbox])
  return {
    refreshing: result.key !== key,
    ...(result.key === key || (result.path === path && result.mailbox === mailbox && result.data) ? result : {}),
    reload: () => setAttempt(n => n + 1),
  }
}

const connectionMessages = {
  offline: 'Offline. Reconnect to sync. Saved mail remains available.',
  credentials: 'Wrong credentials. Check the server account settings before retrying.',
  database: 'Database unavailable. Retry the connection check in the top bar.',
  unavailable: 'Server unavailable. Reconnecting automatically.',
  limit: 'IMAP connection limit reached. Try again later.',
}

export function ConnectionNotice({ state }) {
  const message = connectionMessages[state]
  const tone = ['credentials', 'database', 'unavailable'].includes(state) ? 'error' : 'offline'
  return message && <p role="status" className={tone + ' mb-6 rounded-control p-4'}>{message}</p>
}

export function Loading({ label = 'attachments' }) {
  return <div role="status" className="panel p-6 space-y-4">
    <span className="sr-only">Loading {label}</span>
    {[1,2,3].map(n => <div key={n} className="h-8 rounded bg-(--surface-container) animate-pulse" />)}
  </div>
}

export function ErrorNotice({ resource }) {
  return <div role="alert" className="flex flex-wrap items-center gap-3 error p-4 rounded-control">
    <span>{resource.error.message}{resource.retrying && ' Retrying automatically.'}</span>
    <button className="outline-action" onClick={resource.reload}>Retry</button>
  </div>
}

