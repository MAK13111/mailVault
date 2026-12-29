import { useEffect, useState } from 'react'
import { CircleAlert, KeyRound, LoaderCircle, Wifi, WifiOff } from 'lucide-react'
import { checkStatus, retryDelay } from '../connection'

const states = {
  checking: ['Checking', LoaderCircle, 'checking'],
  online: ['Online', Wifi, 'online'],
  offline: ['Offline', WifiOff, 'offline'],
  credentials: ['Wrong credentials', KeyRound, 'error'],
  database: ['Database unavailable', CircleAlert, 'error'],
  limit: ['IMAP connection limit reached', CircleAlert, 'offline'],
  unavailable: ['Server unavailable', CircleAlert, 'error'],
}

export default function Connection({ onChange }) {
  const [state, setState] = useState('checking')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => { onChange(state) }, [state, onChange])

  useEffect(() => {
    let timer
    let controller
    let disposed = false
    let credentialsFailed = false
    let retries = 0

    async function refresh() {
      if (credentialsFailed || controller || disposed || document.hidden) return
      clearTimeout(timer)
      controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 45000)
      let next
      try {
        next = await checkStatus(controller.signal)
      } catch {
        next = navigator.onLine ? 'unavailable' : 'offline'
      } finally {
        clearTimeout(timeout)
        controller = null
      }
      if (disposed) return
      setState(next)
      credentialsFailed = next === 'credentials'
      if (next === 'unavailable') timer = setTimeout(refresh, retryDelay(retries++))
      else {
        retries = 0
        if (!credentialsFailed) timer = setTimeout(refresh, 60000)
      }
    }

    const resume = () => {
      if (!document.hidden && !controller && !timer) refresh()
    }
    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(timer)
        timer = null
      } else resume()
    }
    timer = setTimeout(refresh, 0)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', refresh)
    return () => {
      disposed = true
      clearTimeout(timer)
      controller?.abort()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', refresh)
    }
  }, [attempt])

  const [label, Icon, tone] = states[state]
  const canRetry = state !== 'checking' && state !== 'online'
  const content = <><Icon aria-hidden="true" size={14} strokeWidth={2.2} />{label}</>
  return (
    <span role="status" aria-live="polite" className="inline-flex">
      {canRetry ? (
        <button type="button" className={'pill ' + tone} title="Retry connection check"
          aria-label={label + '. Retry connection check'}
          onClick={() => { setState('checking'); setAttempt(n => n + 1) }}>
          {content}
        </button>
      ) : <span className={'pill ' + tone}>{content}</span>}
    </span>
  )
}
