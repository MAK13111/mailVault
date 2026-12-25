import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { BadgeCheck, Check, ClipboardCheck, ExternalLink, MailOpen, Search } from 'lucide-react'
import { dateTime, request } from './attachmentApi'
import { CATEGORIES, categoryPath, categoryTone, confidenceTier, formatConfidence } from './analysisData'
import { ErrorNotice, Loading, useResource } from './Resource'
import './analysis.css'

const received = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
})
const title = 'AI mail categories'
const subjectOf = mail => mail.subject || '(No subject)'

function CategoryInspector({ row, onSaved }) {
  const navigate = useNavigate()
  const analysis = row.analysis || {}
  const [choice, setChoice] = useState(analysis.category || 'others')
  const [saving, setSaving] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setChoice(analysis.category || 'others')
    setError('')
  }, [row.id, analysis.category])

  async function openMail() {
    if (opening) return
    setOpening(true)
    setError('')
    try {
      const mail = await request('/emails/' + encodeURIComponent(row.id))
      const available = (mail.attachments || []).find(file => file.downloadStatus === 'done' && file.fileId)
      if (available) {
        navigate('/attachments/' + encodeURIComponent(available.id))
      } else {
        navigate('/attachments?emailId=' + encodeURIComponent(row.id))
      }
    } catch (failure) {
      setError(failure.message)
    } finally {
      setOpening(false)
    }
  }

  async function save() {
    if (saving || choice === analysis.category) return
    setSaving(true)
    setError('')
    try {
      const updated = await request('/emails/' + encodeURIComponent(row.id) + '/category', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: choice }),
      })
      onSaved(
        updated.category === 'resume' && updated.status === 'pending'
          ? 'Saved as resume.'
          : 'Category saved and locked as user correction.'
      )
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <aside aria-label="Category details" className="panel p-6 space-y-4 wrap-anywhere">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={'pill font-mono ' + (analysis.categorySource === 'user' ? 'cat-resume' : 'read-only')}>
          source: {analysis.categorySource || 'unknown'}
        </span>
        <span className={'font-mono font-medium ' + confidenceTier(analysis.confidence).text}>confidence: {formatConfidence(analysis.confidence)}</span>
      </div>
      <div>
        <h2 className="text-lg font-semibold leading-snug">{subjectOf(row)}</h2>
        <p className="muted text-[13px] mt-1">
          From: {row.fromName ? row.fromName + ' ' : ''}{row.fromEmail || 'Unknown'}
        </p>
        <p className="muted text-[13px]">Received: {dateTime.format(new Date(row.receivedAt))} IST</p>
      </div>
      <div className="breakdown-box space-y-1">
        <div className="text-xs font-medium muted">Classification reason</div>
        <p className="text-[13px]">{analysis.reason || 'No reason recorded.'}</p>
      </div>
      {analysis.status === 'failed' && (
        <p role="alert" className="error rounded-control p-3 text-[13px]">
          Analysis failed{analysis.error ? ': ' + analysis.error : '.'}
        </p>
      )}
      <div className="space-y-2">
        <label className="block text-xs font-medium muted" htmlFor="override-category">
          Override category (locks as user)
        </label>
        <select
          id="override-category"
          className="analysis-select w-full"
          value={choice}
          disabled={saving}
          onChange={event => setChoice(event.target.value)}
        >
          {CATEGORIES.map(item => (
            <option key={item.key} value={item.key}>{item.key}</option>
          ))}
        </select>
        <button
          type="button"
          className="primary-action w-full"
          disabled={saving || choice === analysis.category}
          onClick={save}
        >
          <Check size={15} aria-hidden="true" />
          {saving ? 'Saving...' : 'Save category'}
        </button>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className="outline-action flex-1 py-2 text-[13px]"
            disabled={opening}
            onClick={openMail}
          >
            <MailOpen size={15} aria-hidden="true" />
            {opening ? 'Opening...' : 'Open mail'}
          </button>
          <Link
            to={'/mails?id=' + encodeURIComponent(row.id)}
            className="outline-action flex-1 py-2 text-[13px]"
          >
            <ExternalLink size={14} aria-hidden="true" />
            All mails
          </Link>
        </div>
      </div>
      {error && <p role="alert" className="error rounded-control p-3 text-[13px]">{error}</p>}
      <p className="muted text-xs leading-relaxed">
        Only qualifying attachments from the previous calendar month are eligible for resume analysis.
      </p>
    </aside>
  )
}

export default function Categories() {
  const [params] = useSearchParams()
  const initialCategory = CATEGORIES.some(c => c.key === params.get('category')) ? params.get('category') : 'all'
  const [category, setCategory] = useState(initialCategory)
  const [needsReview, setNeedsReview] = useState(params.get('needsReview') === 'true')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')

  const list = useResource(categoryPath({ category, needsReview, query, page }), revision)
  const stats = useResource('/stats', revision)
  const data = list.data
  const counts = stats.data?.analysis?.categoryCounts
  const totalCategorized = counts
    ? (counts.resume ?? 0) + (counts.others ?? 0)
    : null
  const reviewCount = stats.data?.analysis?.needsReview
  const resumeCount = counts?.resume

  useEffect(() => {
    document.title = title + ' | MailVault'
    window.scrollTo(0, 0)
  }, [])

  useEffect(() => {
    if (search === query) return
    const timer = setTimeout(() => { setQuery(search); setPage(1) }, 250)
    return () => clearTimeout(timer)
  }, [search, query])

  const row = data?.items?.find(item => item.id === selected) || data?.items?.[0] || null
  const pages = data ? Math.ceil(data.total / 25) : 0

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1>{title}</h1>
          <p className="muted mt-2">
            {totalCategorized != null ? totalCategorized.toLocaleString('en-IN') + ' received mails ' : 'Received mails '}
            sorted by Brainer &amp; header rules. Sent mails are excluded. User corrections are never overwritten.
          </p>
        </div>
        <Link to="/resumes" className="primary-action shrink-0">
          <BadgeCheck size={16} aria-hidden="true" />
          View ranked resumes{resumeCount != null ? ' (' + resumeCount.toLocaleString('en-IN') + ')' : ''}
        </Link>
      </div>

      <div className="panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Mail categories" className="segments">
            <button
              type="button"
              aria-pressed={category === 'all'}
              onClick={() => { setCategory('all'); setPage(1) }}
            >
              All{totalCategorized != null ? ' (' + totalCategorized.toLocaleString('en-IN') + ')' : ''}
            </button>
            {CATEGORIES.map(item => (
              <button
                key={item.key}
                type="button"
                aria-pressed={category === item.key}
                onClick={() => { setCategory(item.key); setPage(1) }}
              >
                {item.label}{counts ? ' (' + counts[item.key].toLocaleString('en-IN') + ')' : ''}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="review-toggle"
            aria-pressed={needsReview}
            onClick={() => { setNeedsReview(value => !value); setPage(1) }}
          >
            <ClipboardCheck size={14} aria-hidden="true" />
            Needs review{reviewCount != null ? ' (' + reviewCount.toLocaleString('en-IN') + ')' : ''}
          </button>
        </div>
        <label className="relative w-full max-w-80">
          <Search size={15} className="absolute left-3 top-2.5 muted" aria-hidden="true" />
          <input
            type="search"
            aria-label="Search categorized mail"
            className="mail-input w-full pl-9"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Search subject, sender or message ID..."
          />
        </label>
      </div>

      {notice && <p role="status" className="online rounded-control p-3 text-[13px]">{notice}</p>}
      {list.error ? <ErrorNotice resource={list} /> : !data ? <Loading label="categories" /> : !row ? (
        <div className="panel p-8 text-center">
          <h2 className="font-semibold">No categorized mails match these filters.</h2>
          <p className="muted mt-2">
            {needsReview || category !== 'all' || query.trim()
              ? 'Try clearing a filter or search term.'
              : 'Received mails appear here after Brainer or header rules classify them.'}
          </p>
          {(needsReview || category !== 'all' || query.trim()) && (
            <button
              type="button"
              className="outline-action mt-3"
              onClick={() => { setCategory('all'); setNeedsReview(false); setSearch(''); setQuery(''); setPage(1) }}
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <div className="split-grid">
          <div className="panel min-w-0">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Categorized mail table">
              <table className="analysis-table">
                <thead>
                  <tr>
                    <th>Subject &amp; Sender</th>
                    <th>Category</th>
                    <th>Source</th>
                    <th>Confidence</th>
                    <th>Received (IST)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(item => {
                    const analysis = item.analysis || {}
                    const conf = formatConfidence(analysis.confidence)
                    const tier = confidenceTier(analysis.confidence)
                    const confTone = analysis.categorySource === 'ai' ? tier.text + ' font-medium' : 'muted'
                    return (
                      <tr
                        key={item.id}
                        data-selected={row.id === item.id}
                        onClick={() => setSelected(item.id)}
                      >
                        <td>
                          <button
                            type="button"
                            aria-pressed={row.id === item.id}
                            className="block text-left font-medium text-sm wrap-anywhere"
                          >
                            {subjectOf(item)}
                          </button>
                          <span className="font-mono text-xs muted wrap-anywhere">
                            {item.fromEmail || item.fromName || 'Unknown'}
                          </span>
                        </td>
                        <td>
                          <span className={'pill whitespace-nowrap ' + categoryTone(analysis.category)}>
                            {analysis.category || 'pending'}
                          </span>
                        </td>
                        <td className={'font-mono text-xs ' + (analysis.categorySource === 'rule' ? 'text-(--secondary)' : 'muted')}>
                          {analysis.categorySource || '\u2014'}
                        </td>
                        <td className="font-mono text-xs whitespace-nowrap">
                          {analysis.needsReview ? (
                            <span className={'pill font-mono ' + tier.pill}>{conf} &middot; review</span>
                          ) : (
                            <span className={confTone}>{conf}</span>
                          )}
                        </td>
                        <td className="font-mono text-xs muted whitespace-nowrap">
                          <time dateTime={item.receivedAt} title={dateTime.format(new Date(item.receivedAt))}>
                            {received.format(new Date(item.receivedAt))}
                          </time>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <footer className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs border-t border-(--outline-variant)">
                <span className="mr-auto muted">{data.total.toLocaleString('en-IN')} matching</span>
                <button type="button" className="outline-action" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                Page {page} of {pages}
                <button type="button" className="outline-action" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
              </footer>
            )}
          </div>
          <CategoryInspector row={row} onSaved={message => { setNotice(message); setRevision(n => n + 1) }} />
        </div>
      )}
    </section>
  )
}
