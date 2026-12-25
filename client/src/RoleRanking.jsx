import { useState } from 'react'
import { ListOrdered } from 'lucide-react'
import { request } from './attachmentApi'
import { aiStatusInfo, formatResumeScore } from './analysisData'

export default function RoleRanking({ ai }) {
  const [role, setRole] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const paused = ai && !aiStatusInfo(ai).active

  async function rank(event) {
    event.preventDefault()
    if (!role.trim() || paused || busy) return
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const data = await request('/candidates/rank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: role.trim() }),
      })
      setResult({ role: role.trim(), rows: data.ranking })
    } catch (failure) {
      setError(failure.code === 'AI_PAUSED' ? 'Role ranking is currently unavailable. Try again later.' : failure.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="panel px-4 py-3">
      <summary className="cursor-pointer font-semibold">Rank candidates for a role</summary>
      <form onSubmit={rank} className="mt-4 flex flex-wrap items-end gap-3" aria-busy={busy}>
        <div className="min-w-0 flex-auto">
          <label htmlFor="ranking-role" className="block text-sm font-medium">Role requirements</label>
          <input id="ranking-role" className="analysis-input mt-1 w-full" value={role}
            onChange={event => setRole(event.target.value)} placeholder="e.g. PLC commissioning with on-site experience"
            maxLength={1500} required disabled={busy} aria-describedby="ranking-scope" />
        </div>
        <button className="primary-action" type="submit" disabled={busy || paused || !role.trim()}>
          <ListOrdered size={15} aria-hidden="true" />{busy ? 'Ranking candidates?' : 'Rank candidates'}
        </button>
      </form>
      <p id="ranking-scope" className="muted mt-2 text-xs">Ranks saved profiles from this month and last month in Kolkata.</p>
      {paused && <p className="muted mt-2 text-sm">Role ranking is paused. Saved profiles are available below.</p>}
      {error && <p role="alert" className="error mt-3 rounded-control p-3 text-sm">{error}</p>}
      <div aria-live="polite" className="wrap-anywhere">
        {busy && <p className="muted mt-3 text-sm">Reviewing saved profiles?</p>}
        {result && (
          <section className="mt-4 space-y-2" aria-label="Role ranking results">
            <h2 className="text-sm font-semibold">Role fit for {result.role}</h2>
            {!result.rows.length ? <p className="muted text-sm">No saved candidates matched this role.</p> : (
              <ol className="list-decimal space-y-3 pl-6">
                {result.rows.map(row => (
                  <li key={row.id} className="border-t border-(--outline-variant) pt-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{row.name || 'Unnamed candidate'}</span>
                      <span className="font-mono text-xs">Role fit {formatResumeScore(row.score)}</span>
                    </div>
                    <p className="muted mt-1">{row.reason}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>
    </details>
  )
}
