import { useEffect, useState } from 'react'
import { PauseCircle, RefreshCw } from 'lucide-react'
import { request } from './attachmentApi'
import { ErrorNotice, Loading, useResource } from './Resource'
import { validRange } from './mailFilters'

function Progress({ run, disabled, resume }) {
  const paused = run.status === 'paused'
  const running = run.status === 'running'
  const tone = { paused: 'offline', running: 'read-only', failed: 'error', completed: 'online' }
  return <div className="panel p-4 flex flex-wrap items-center gap-4">
    <span className={'pill ' + tone[run.status]}>
      {paused && <PauseCircle size={14}/>}{run.status}
    </span>
    <div className="grow min-w-0" role="status">
      <p>{paused && <strong>{run.from ? run.from + ' to ' + run.to : 'All dates'} &middot; </strong>}
        {run.processed} of {run.total} processed &middot; {run.failed} failed
      </p>
      {run.errorMessage && <p className="muted text-[13px] wrap-anywhere">
        {run.errorMessage === 'CONNECTION_LIMIT' ? 'IMAP connection limit reached. Resume after the server allows a new connection.' : run.errorMessage}
      </p>}
      {paused && <p className="muted text-[13px]">Saved mail is safe. Resuming skips completed mail and retries failures.</p>}
      {running && <progress className="w-full h-2 accent-(--primary)" aria-label="Sync progress"
        value={run.total ? run.processed : undefined} max={run.total || 1}/>}
    </div>
    {paused && <div className="flex flex-col items-end gap-1 min-w-0">
      <button className="outline-action" disabled={disabled} onClick={resume}>Resume sync</button>
      <span className="muted text-xs font-mono max-w-full wrap-anywhere">{run.runId}</span>
    </div>}
  </div>
}

export default function SyncControls({ dates, filters, summary, connection, onProgress }) {
  const [revision, setRevision] = useState(0)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState('')
  const current = useResource('/sync/current', revision)
  const run = current.data
  const running = run?.status === 'running'
  const paused = useResource('/sync/paused', [run?.runId, run?.status].join('-'))
  const blocked = sending || running || current.refreshing || !run || connection !== 'online'
  const version = run?.runId ? [run.runId, run.status, run.processed, run.failed].join('-') : ''
  const runId = run?.runId
  const syncError = run?.errorMessage

  useEffect(() => {
    if (!run || sending) return
    const timer = setTimeout(() => setRevision(n => n + 1), running ? 2000 : 15000)
    return () => clearTimeout(timer)
  }, [run, running, sending])

  useEffect(() => {
    if (running) setProblem('')
    onProgress(version)
  }, [version, running, onProgress])

  useEffect(() => {
    if (syncError && !running) console.error('Email sync failed.', { runId, message: syncError })
  }, [runId, running, syncError])

  async function sync(id) {
    if (blocked || (!id && !validRange(dates))) return
    setProblem('')
    setSending(true)
    try {
      if (id) await request('/sync/' + encodeURIComponent(id) + '/resume', { method: 'POST' })
      else await request('/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dates),
      })
    } catch (error) {
      setProblem(error.code === 'SYNC_RUNNING' ? 'The server is busy with another operation. Check the current progress before trying again.' : error.message)
    } finally {
      setRevision(n => n + 1)
      setSending(false)
    }
  }

  return <>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div><h1>All saved mails &amp; read activity</h1>
        <p className="muted mt-2">{summary}Unread messages stay unread on the mail server.</p>
      </div>
      <div className="flex items-center flex-wrap gap-2">
        {filters}
        <button className="primary-action" disabled={blocked || !validRange(dates)} onClick={() => sync()}>
          <RefreshCw size={14} className={sending || running ? 'animate-spin' : ''}/>
          {sending ? 'Please wait...' : running ? 'Syncing...' : 'Start sync'}
        </button>
      </div>
    </div>
    {problem && !running && <div role="alert" className="error p-3 rounded-control">{problem}</div>}
    {!run && !current.error && <Loading label="sync status"/>}
    {current.error && <ErrorNotice resource={current}/>}
    {paused.error && <ErrorNotice resource={paused}/>}
    {run && ['running', 'completed', 'failed'].includes(run.status) && <Progress run={run}/>}
    {paused.data?.items.filter(item => !running || item.runId !== run.runId).map(item =>
      <Progress key={item.runId} run={item} disabled={blocked || paused.refreshing} resume={() => sync(item.runId)}/>
    )}
  </>
}
