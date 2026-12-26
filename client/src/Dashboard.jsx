import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, RefreshCw } from 'lucide-react'
import { request } from './attachmentApi'
import { ErrorNotice, Loading, useResource } from './Resource'
import { AiProgressBar, AnalysisCharts, Charts, Metrics } from './DashboardCharts'
import { retryRequest } from './dashboardData'
import './dashboard.css'

const actions = { mail: 'Retry mail', download: 'Retry download', extraction: 'Retry extraction' }

function Failures({ items, connection, refresh, refreshing }) {
  const [active, setActive] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [watch, setWatch] = useState(false)
  const [poll, setPoll] = useState(0)
  function followSync() {
    setPoll(n => n + 1)
    setWatch(true)
  }
  const progress = useResource(watch ? '/sync/current' : null, poll)
  const run = progress.data

  useEffect(() => {
    if (!watch || !run || progress.refreshing) return
    if (run.status === 'running') {
      const timer = setTimeout(() => setPoll(n => n + 1), 2000)
      return () => clearTimeout(timer)
    }
    setWatch(false)
    setError(run.errorMessage || '')
    setNotice(run.errorMessage ? '' : 'Sync ' + run.status + '. ' + run.processed + ' processed, ' + run.failed + ' failed.')
    if (run.errorMessage) console.error('Email sync failed.', { runId: run.runId, message: run.errorMessage })
    refresh()
  }, [watch, run, progress.refreshing, refresh])

  async function retry(item) {
    setActive(item)
    setError('')
    setNotice('')
    try {
      await request(...retryRequest(item))
      if (item.type === 'mail') {
        followSync()
        setNotice('Sync started for ' + item.retry.body.from + '.')
      } else {
        setNotice('Retry accepted for ' + item.originalName + '.')
      }
      refresh()
    } catch (failure) {
      setError(failure.message)
      if (failure.code === 'SYNC_RUNNING') followSync()
    } finally {
      setActive(null)
    }
  }

  return <section aria-labelledby="failures">
    <h2 id="failures" className="font-semibold text-xl">Failed items</h2>
    <p className="muted text-[13px]">Retrying a mail syncs its received date. File retries process the selected attachment.</p>
    {error && <p className="error rounded-control mt-3 p-3" role="alert">{error}</p>}
    {notice && <p className="mt-3" role="status">{notice} {watch && <Link className="underline" to="/mails">View progress</Link>}</p>}
    {progress.error && <ErrorNotice resource={progress}/>}
    <div className="panel mt-4 failure-scroll" tabIndex={items.length ? 0 : undefined} role="region" aria-label="Failed items table">
      {!items.length ? <p className="p-5 muted">No mail or files need attention.</p> :
        <table className="failure-table">
          <thead><tr><th>File or subject</th><th>Storage path</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{items.map(item => {
            const name = item.originalName || item.subject || '(No subject)'
            const needsMailbox = item.type !== 'extraction'
            return <tr key={[item.type, item.emailId, item.attachmentId].join(':')}>
              <td>{item.attachmentId
                ? <Link className="hover:underline" to={'/attachments/' + item.attachmentId}>{name}</Link> : <span>{name}</span>}
                {item.type === 'mail' && <small className="block muted">{item.retry.body.from}</small>}
              </td>
              <td className="font-mono text-xs muted">{item.storagePath || '\u2014'}</td>
              <td className="muted">{item.reason}</td>
              <td><span className="pill error">failed</span></td>
              <td><button className="outline-action whitespace-nowrap"
                disabled={Boolean(active || watch || refreshing || (needsMailbox && connection !== 'online'))}
                onClick={() => retry(item)}>{active === item ? 'Retrying...' : actions[item.type]}</button></td>
            </tr>
          })}</tbody>
        </table>}
    </div>
  </section>
}

export default function Dashboard({ connection }) {
  const [revision, setRevision] = useState(0)
  const resource = useResource('/stats', revision)
  const stats = resource.data
  const refresh = useCallback(() => setRevision(n => n + 1), [])

  useEffect(() => {
    document.title = 'Mailbox & AI analysis dashboard | MailVault'
    window.scrollTo(0, 0)
  }, [])
  useEffect(() => {
    const run = stats?.analysis?.ai?.scoreRun
    if ((!stats?.extraction.queued && !(run && !run.completedAt)) || resource.refreshing) return
    const timer = setTimeout(refresh, 5000)
    return () => clearTimeout(timer)
  }, [stats, resource.refreshing, refresh])

  const analysis = stats?.analysis
  return <div className="space-y-8">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1>Mailbox &amp; AI analysis dashboard</h1>
        {stats && <p className="mt-2 muted wrap-anywhere">Account: <span className="text-xs font-mono text-(--on-surface)">{stats.accountEmail}</span> &middot; {analysis ? 'Archive totals, AI categories, department split, and failed items' : 'Totals, charts and failed items from saved data'}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {analysis ? (
          <>
            <Link to="/mails" className="outline-action py-2 px-3 text-[13px]"><RefreshCw size={14} aria-hidden="true"/>Open all mails</Link>
            <Link to="/resumes?priority=view_first" className="primary-action"><BadgeCheck size={15} aria-hidden="true"/>Review top candidates ({analysis.unviewedViewFirst.toLocaleString('en-IN')})</Link>
          </>
        ) : (
          <Link to="/mails" className="primary-action"><RefreshCw size={15} aria-hidden="true"/>Open all mails</Link>
        )}
      </div>
    </div>
    {resource.error ? <ErrorNotice resource={resource}/> : !stats ? <Loading label="dashboard"/> : <>
      {!stats.savedMails && <p className="panel p-5">No saved mail yet. <Link className="underline" to="/mails">Choose dates and start a sync</Link></p>}
      <Metrics stats={stats}/>
      {analysis && <AiProgressBar ai={analysis.ai} onRetried={refresh}/>}
      {analysis && <AnalysisCharts analysis={analysis}/>}
      <Charts stats={stats}/>
      <Failures items={stats.needsAttention} connection={connection} refresh={refresh} refreshing={resource.refreshing}/>
    </>}
  </div>
}
