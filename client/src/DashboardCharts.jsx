import { Link } from 'react-router-dom'
import { CircleAlert, Mail, Paperclip, ScanText } from 'lucide-react'
import { chartStep, percentage } from './dashboardData'

const number = value => value.toLocaleString('en-IN')
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function Metric({ label, icon: Icon, color, count, children }) {
  return <article className="panel p-6">
    <h2 className="muted flex justify-between items-center text-xs font-medium">
      {label}<Icon size={16} style={{ color }} aria-hidden="true"/>
    </h2>
    <p className="font-display text-4xl font-semibold mt-1 wrap-anywhere"
      style={{ color: color === 'var(--error)' && count ? color : undefined }}>{number(count)}</p>
    <p className="muted text-[13px] mt-2">{children}</p>
  </article>
}

export function Metrics({ stats }) {
  const { folderCounts, extraction } = stats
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
    <p className="muted text-[13px]">{number(stats.uniqueFiles)} unique PDF, DOC and DOCX files</p>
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
