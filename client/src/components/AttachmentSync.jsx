import { useState } from 'react'
import { request } from '../attachmentApi'

export default function AttachmentSync({ emailId, onFinished }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  async function sync() {
    setBusy(true)
    setResult(null)
    setError('')
    let synced
    try {
      synced = await request('/emails/' + encodeURIComponent(emailId) + '/attachments/sync', { method: 'POST' })
      setResult(synced)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
      onFinished(synced)
    }
  }

  return <div className="flex flex-wrap items-center gap-2 text-xs">
    <button type="button" className="outline-action" disabled={busy} onClick={sync}>
      {busy ? 'Syncing attachments…' : 'Sync mail attachments'}
    </button>
    {error && <span role="alert" className="error rounded-control px-2 py-1">{error}</span>}
    {result && <span role="status" className="muted">
      {result.queued > 0 ? 'Text extraction queued for ' + result.queued + (result.queued === 1 ? ' document.' : ' documents.')
        : 'No documents queued for extraction.'}
      {result.failed > 0 && ' ' + result.failed + ' could not be downloaded.'}
      {result.rejected > 0 && ' ' + result.rejected + ' rejected by file checks.'}
    </span>}
  </div>
}
