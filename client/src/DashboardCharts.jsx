import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, CircleAlert, ClipboardCheck, Mail, Paperclip, RefreshCw, ScanText, Sparkles } from 'lucide-react'
import { request } from './attachmentApi'
import { percentage } from './dashboardData'
import { aiStatusInfo, categoryTrendStep, categoryTrendValues, scoreRunDates, usageBarColor } from './analysisData'
import { chartStep } from './dashboardData'
import './analysis.css'

const number = value => (value || 0).toLocaleString('en-IN')
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function Metric({ label, icon: Icon, color, count, tintWhenPositive = false, children }) {
  return <article className="panel p-6">
    <h2 className="muted flex justify-between items-center text-xs font-medium">
      {label}<Icon size={16} style={{ color }} aria-hidden="true"/>
    </h2>
    <p className="font-display text-4xl font-semibold mt-1 wrap-anywhere"
      style={{ color: (tintWhenPositive || color === 'var(--error)') && count ? color : undefined }}>{number(count)}</p>
    <p className="muted text-[13px] mt-2">{children}</p>
  </article>
}

export function Metrics({ stats }) {
  const { folderCounts, extraction, analysis } = stats
  if (analysis) {
    return <section aria-label="Archive and AI totals" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <Metric label="Saved mails" icon={Mail} color="var(--primary)" count={stats.savedMails}>
        Inbox {number(folderCounts.inbox)} &middot; {number(stats.uniqueFiles)} unique files
      </Metric>
      <Metric label={'Unviewed \u201cview_first\u201d'} icon={BadgeCheck} color="var(--success)" tintWhenPositive count={analysis.unviewedViewFirst}>
        Rating 7.0+ &middot; {number(analysis.priorityCounts.view_first)} total view_first
      </Metric>
      <Metric label="Needs review" icon={ClipboardCheck} color="var(--warning)" tintWhenPositive count={analysis.needsReview}>
        Confidence &lt; 0.70
      </Metric>
      <Metric label="Failed items" icon={CircleAlert} color="var(--error)" count={stats.failedItems}>
        {stats.failedItems ? 'Retryable from queue below' : 'No failures to review'}
      </Metric>
    </section>
  }
  return <section aria-label="Archive totals" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
    <Metric label="Saved mails" icon={Mail} color="var(--primary)" count={stats.savedMails}>
      Inbox {number(folderCounts.inbox)} &middot; Sent {number(folderCounts.sent)}
    </Metric>
    <Metric label="Unique files stored" icon={Paperclip} color="var(--secondary)" count={stats.uniqueFiles}>
      {number(stats.records)} records &middot; {number(stats.duplicates)} duplicates
    </Metric>
    <Metric label="Extracted &amp; OCR" icon={ScanText} color="var(--success)" count={stats.extracted}>
      {number(extraction.direct)} direct &middot; {number(extraction.ocr)} OCR
    </Metric>
    <Metric label="Failed items" icon={CircleAlert} color="var(--error)" count={stats.failedItems}>
      {stats.failedItems ? 'Review and retry below' : 'No failures to review'}
    </Metric>
  </section>
}

export function AiProgressBar({ ai, onRetried }) {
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

  const run = ai.scoreRun
  return <section aria-label="AI analysis progress" className="panel p-5 space-y-3">
    {run && <p role="status" className="text-sm">
      <strong>{run.completedAt ? 'Resume scoring complete' : ai.pauseReason ? 'Resume scoring paused' : 'Resume scoring in progress'}</strong>
      {' ? '}{scoreRunDates(run)}
    </p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className={'pill ' + info.tone}>
          <Sparkles size={13} aria-hidden="true"/>{info.label}
        </span>
        <p className="text-[13px]">
          Done: <strong>{number(ai.done)}</strong> &middot; Pending: <strong>{number(ai.pending)}</strong> &middot; Failed: <strong>{number(ai.failed)}</strong>
        </p>
        {info.detail && <span className="muted text-xs">{info.detail}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="font-mono muted">Used today: {number(ai.usedToday)} / {number(ai.dailyLimit)} free requests</span>
        {ai.failed > 0 && (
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

function CategoryTrend({ days }) {
  const step = categoryTrendStep(days)
  const height = count => (count / (3 * step)) * 100 + '%'
  return <section className="panel p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="text-base font-semibold">7-day category trend</h2>
        <p className="muted text-[13px]">Received mails classified per day (Kolkata)</p>
      </div>
      <div className="flex flex-wrap gap-3 text-xs muted">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-(--primary)"/>Resume</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-(--surface-container-high)"/>Others</span>
      </div>
    </div>
    <div className="trend-chart" role="group" aria-label="Daily classified mail counts">
      {[0, 1, 2, 3].map(tick => <div key={tick} aria-hidden="true" className="chart-line" style={{ bottom: tick * 100 / 3 + '%' }}>
        <span>{number(step * tick)}</span>
      </div>)}
      {days.map(day => {
        const { resume, others } = categoryTrendValues(day)
        const label = date.format(new Date(day.date))
        const summary = day.date + ': ' + number(resume) + ' resume, ' + number(others) + ' others'
        return <div key={day.date} tabIndex={0} role="img" aria-label={summary} className="trend-day">
          <i className="bar-resume" style={{ height: height(resume) }}/>
          <i className="bar-others" style={{ height: height(others) }}/>
          <time dateTime={day.date}>{label}</time>
          <span className="day-values">{summary}</span>
        </div>
      })}
    </div>
  </section>
}

const categoryBars = [
  ['others', 'others', 'on-surface-variant'],
  ['resume', 'resume', 'primary'],
]

function MailsPerCategory({ categoryCounts }) {
  const total = categoryBars.reduce((sum, [key]) => sum + (categoryCounts[key] || 0), 0)
  return <section className="panel p-4 sm:p-6 flex flex-col justify-between gap-4">
    <div>
      <h2 className="text-base font-semibold">Mails per category</h2>
      <p className="muted text-[13px]">{number(total)} classified received mails</p>
      {categoryBars.map(([key, label, color]) => {
        const count = categoryCounts[key] || 0
        const percent = percentage(count, total) + '%'
        return <div key={key} className="mt-3.5">
          <div className="flex justify-between gap-2 text-xs">
            <span className="font-medium font-mono">{label}</span>
            <span className="muted font-mono">{number(count)} &middot; {percent}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-(--surface-container-low)">
            <div className="h-full rounded-full" style={{ width: percent, background: 'var(--' + color + ')' }}/>
          </div>
        </div>
      })}
    </div>
    <footer className="pt-2 border-t border-(--outline-variant) flex flex-wrap justify-between gap-2 text-[13px] muted">
      Sent mails excluded
      <Link to="/categories" className="text-(--primary) font-medium hover:underline">Inspect categories</Link>
    </footer>
  </section>
}

const deptColors = ['secondary', 'primary', 'success', 'warning']

function ResumesPerDepartment({ byDepartment }) {
  const rows = [...(byDepartment || [])].sort((a, b) => (b.count || 0) - (a.count || 0))
  const total = rows.reduce((sum, item) => sum + (item.count || 0), 0)
  return <section className="panel p-4 sm:p-6">
    <div className="flex items-start justify-between gap-2">
      <div>
        <h2 className="text-base font-semibold">Resumes per department</h2>
        <p className="muted text-[13px]">{number(total)} candidates assigned by rule</p>
      </div>
      <Link to="/departments" className="text-xs text-(--primary) font-medium hover:underline">Manage</Link>
    </div>
    {!rows.length ? <p className="muted text-[13px] mt-4">No candidates assigned yet.</p> : rows.map((row, index) => {
      const name = row.name || 'Unassigned'
      const percent = percentage(row.count || 0, total) + '%'
      const color = row.name ? deptColors[index % deptColors.length] : 'warning'
      return <div key={row.departmentId ?? 'unassigned'} className="mt-3.5">
        <div className="flex justify-between gap-2 text-xs">
          <span className="font-medium">{name}</span>
          <span className="muted font-mono">{number(row.count)} &middot; {percent}</span>
        </div>
        <div className="mt-1 h-2 rounded-full bg-(--surface-container-low)">
          <div className="h-full rounded-full" style={{ width: percent, background: 'var(--' + color + ')' }}/>
        </div>
      </div>
    })}
  </section>
}

const priorityTiles = [
  ['view_first', 'View first (70+)'],
  ['worth_a_look', 'Worth a look (50-69)'],
  ['low', 'Low (1-49)'],
  ['not_rated', 'not_rated'],
]

function PrioritySplit({ priorityCounts }) {
  const total = Object.values(priorityCounts || {}).reduce((sum, n) => sum + n, 0)
  return <section className="panel p-4 sm:p-6 flex flex-col justify-between gap-4">
    <div className="flex items-start justify-between gap-2">
      <div>
        <h2 className="text-base font-semibold">Candidate priority split</h2>
        <p className="muted text-[13px]">100-point scoring tiers across {number(total)} resumes</p>
      </div>
      <Link to="/resumes" className="text-xs text-(--primary) font-medium hover:underline">Open resumes</Link>
    </div>
    <div className="grid grid-cols-2 gap-3">
      {priorityTiles.map(([key, label]) => (
        <Link key={key} to={'/resumes?priority=' + key} className={'priority-tile ' + key + ' hover:opacity-90 transition-opacity'}>
          <span className="text-xs font-medium">{label}</span>
          <span className="font-display text-3xl font-semibold">{number(priorityCounts?.[key] || 0)}</span>
        </Link>
      ))}
    </div>
  </section>
}

export function AnalysisCharts({ analysis }) {
  return <div className="space-y-4">
    <div className="grid gap-4 lg:grid-cols-[1.41fr_1fr]">
      <CategoryTrend days={analysis.perDay || []}/>
      <MailsPerCategory categoryCounts={analysis.categoryCounts || {}}/>
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      <ResumesPerDepartment byDepartment={analysis.byDepartment || []}/>
      <PrioritySplit priorityCounts={analysis.priorityCounts || {}}/>
    </div>
  </div>
}

function Activity({ days }) {
  const step = chartStep(days)
  const height = count => (count / (3 * step)) * 100 + '%'
  return <section className="panel p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="text-base font-semibold">Saved mails &amp; attachments (7 days)</h2>
        <p className="muted text-[13px]">By date received in Kolkata</p>
      </div>
      <div className="chart-key"><span>Mails</span><span>Files</span></div>
    </div>
    <div className="activity" role="group" aria-label="Daily mail and attachment counts">
      {[0,1,2,3].map(tick => <div key={tick} aria-hidden="true" className="chart-line" style={{ bottom: tick * 100 / 3 + '%' }}>
        <span>{number(step * tick)}</span>
      </div>)}
      {days.map(day => {
        const label = date.format(new Date(day.date))
        const summary = day.date + ': ' + number(day.mails) + ' mails, ' + number(day.files) + ' files'
        return <div key={day.date} tabIndex={0} role="img" aria-label={summary} className="chart-day">
          <i style={{ height: height(day.mails) }}/><i style={{ height: height(day.files) }}/>
          <time dateTime={day.date}>{label}</time>
          <span className="day-values">{summary}</span>
        </div>
      })}
    </div>
  </section>
}

const groups = [
  ['direct', 'Direct text', 'success'], ['ocr', 'Scanned PDF (OCR)', 'secondary'],
  ['queued', 'Queued for extraction', 'warning'], ['failed', 'Extraction failed', 'error'],
]

function Breakdown({ stats }) {
  return <section className="panel p-4 sm:p-6">
    <h2 className="text-base font-semibold">Extraction status breakdown</h2>
    <p className="muted text-[13px]">{number(stats.uniqueFiles)} unique PDF, DOC and DOCX files ({number(stats.extracted)} extracted &middot; {number(stats.duplicates)} duplicates)</p>
    {groups.map(([key, label, color]) => {
      const count = stats.extraction[key]
      const percent = percentage(count, stats.uniqueFiles) + '%'
      return <div key={key} className="mt-4">
        <div className="flex justify-between gap-2 text-xs">
          <span className="font-medium">{label}</span>
          <span className="muted font-mono">{number(count)} &middot; {percent}</span>
        </div>
        <div className="mt-1 h-2.5 rounded-full bg-(--surface-container-low)">
          <div className="h-full rounded-full" style={{ width: percent, background: 'var(--' + color + ')' }}/>
        </div>
      </div>
    })}
    <footer className="mt-4 pt-2 border-t border-(--outline-variant) flex flex-wrap justify-between gap-2 text-[13px] muted">
      Counted once per SHA-256
      <Link to="/attachments" className="text-(--primary) font-medium hover:underline">Open attachments</Link>
    </footer>
  </section>
}

export function Charts({ stats }) {
  return <div className="grid gap-4 lg:grid-cols-[1.41fr_1fr]">
    <Activity days={stats.perDay}/>
    <Breakdown stats={stats}/>
  </div>
}
