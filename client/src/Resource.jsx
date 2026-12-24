import { useEffect, useState } from 'react'
import { request } from './attachmentApi'

export function useResource(path, revision = 0) {
  const [result, setResult] = useState({})
  const [attempt, setAttempt] = useState(0)
  const key = path + ':' + revision + ':' + attempt
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const { signal } = controller
    request(path, { signal }).then(data => {
      if (!signal.aborted) setResult({ key, path, data })
    }).catch(error => {
      if (!signal.aborted) setResult({ key, path, error })
    })
    return () => controller.abort()
  }, [key, path])
  return { refreshing: result.key !== key, ...(result.key === key || (result.path === path && result.data) ? result : {}), reload: () => setAttempt(n => n + 1) }
}

const connectionMessages = {
  offline: 'Offline. Reconnect to sync. Saved mail remains available.',
  credentials: 'Wrong credentials. Check the server account settings before retrying.',
  database: 'Database unavailable. Retry the connection check in the top bar.',
  unavailable: 'Server unavailable. Retry the connection check in the top bar.',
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
    {resource.error.message} <button className="outline-action" onClick={resource.reload}>Retry</button>
  </div>
}

