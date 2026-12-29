import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, Sparkles } from 'lucide-react'
import { request } from './attachmentApi'
import { aiStatusInfo, usageBarColor } from './analysisData'

const number = value => (value || 0).toLocaleString('en-IN')

export default function AiProgressBar({ ai, onRetried }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  if (!ai) return null
  const info = aiStatusInfo(ai)
  const usagePercent = ai.dailyLimit ? Math.min(100, (ai.usedToday / ai.dailyLimit) * 100) : 0

  async function retryAi() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await request('/ai/retry', { method: 'POST' })
      setNotice('Queued ' + number(result.retried) + ' failed ' + (result.retried === 1 ? 'mail' : 'mails') + ' for retry.')
      onRetried()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return <section aria-label="AI analysis progress" className="panel p-5 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className={'pill ' + info.tone}>
          <Sparkles size={13} aria-hidden="true"/>{info.label}
        </span>
        {info.detail && <span className="muted text-xs">{info.detail}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="font-mono muted">Used today: {number(ai.usedToday)} / {number(ai.dailyLimit)} free requests</span>
        {ai.failed > 0 && onRetried && (
          <button type="button" className="outline-action" disabled={busy} onClick={retryAi}>
            <RefreshCw size={12} aria-hidden="true"/>
            {busy ? 'Retrying...' : 'Retry failed AI'}
          </button>
        )}
        <Link to="/categories" className="text-(--primary) font-medium hover:underline">Open categories</Link>
      </div>
    </div>
    <div className="h-2 rounded-full bg-(--surface-container-low) overflow-hidden" role="progressbar" aria-valuenow={ai.usedToday} aria-valuemin={0} aria-valuemax={ai.dailyLimit} aria-label="Daily AI request usage">
      <div className="h-full rounded-full" style={{ width: usagePercent.toFixed(1) + '%', background: usageBarColor(usagePercent, info.tone === 'error') }}/>
    </div>
    {error && <p role="alert" className="error rounded-control p-2 text-xs">{error}</p>}
    {notice && <p role="status" className="online rounded-control p-2 text-xs">{notice}</p>}
  </section>
}
