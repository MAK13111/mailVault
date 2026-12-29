import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Paperclip, Search } from 'lucide-react'
import { dateTime, status } from './attachmentApi'
import { presetDates, fileCounts, mailPath, unreadLabel, validRange } from './mailFilters'
import { ErrorNotice, Loading, useResource } from './Resource'
import AttachmentSync from './components/AttachmentSync'
import SyncControls from './SyncControls'
import './mails.css'

const received = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
})
const folders = ['All', 'Inbox', 'Sent']
const presets = ['Today', 'This week', 'All', 'Custom range']
const title = 'All saved mails & read activity'
const folderName = mail => mail.folder === 'INBOX' ? 'Inbox' : mail.folder
const subject = mail => mail.subject || '(No subject)'

function MailDetail({ emailId, fileCounts: counts, version, refreshList }) {
  const resource = useResource(emailId ? '/emails/' + encodeURIComponent(emailId) : null, version)
  if (resource.error) return <ErrorNotice resource={resource}/>
  const mail = resource.data
  if (!mail) return <Loading label="mail details"/>
  const tone = { done: 'online', failed: 'error', pending: 'checking' }
  return <aside aria-label="Mail details" className="panel p-6 space-y-4 wrap-anywhere">
    <div className="flex items-center justify-between text-xs">
      <span className={'pill ' + tone[mail.processingStatus]}>{mail.processingStatus}</span>
      {folderName(mail)}
    </div>
    <div>
      <h2 className="text-base font-semibold">{subject(mail)}</h2>
      <p className="muted text-[13px] mt-1">From: {mail.fromName} {mail.fromEmail}</p>
      {mail.source_mail && <p className="muted text-[13px]">Source mailbox: {mail.source_mail}</p>}
      <p className="muted text-[13px]">Received: {dateTime.format(new Date(mail.receivedAt))} IST</p>
    </div>
    <dl className="mail-identity">
      <dt>Mail identity (uidValidity:uid)</dt><dd>{mail.uidValidity}:{mail.uid}</dd>
      <dt>Message-ID</dt><dd>{mail.messageId || 'Unavailable'}</dd>
      {mail.inReplyTo && <><dt>In-Reply-To</dt><dd>{mail.inReplyTo}</dd></>}
      {!!mail.references?.length && <><dt>References</dt><dd>{mail.references.join(' ')}</dd></>}
    </dl>
    <p tabIndex={0} aria-label="Plain mail text" className="whitespace-pre-wrap overflow-auto max-h-80 text-[13px]">{mail.bodyText || 'No plain text available.'}</p>
    {(mail.hasAttachments || mail.attachments.length > 0) && <section className="space-y-2">
      <h3 className="font-medium">Attachments {counts && <span className="muted text-xs">({fileCounts(counts)} saved)</span>}</h3>
      <AttachmentSync key={emailId} emailId={emailId} onFinished={() => { resource.reload(); refreshList?.() }}/>
      {mail.attachments.map(file => <Link key={file.id} to={'/attachments/' + file.id} className="mail-file">
        <Paperclip size={15} className="shrink-0"/><span>{file.originalName}</span>
        <span className="text-xs ml-auto">{status(file)}</span>
      </Link>)}
    </section>}
  </aside>
}

export function LinkedMail({ emailId }) {
  return <section className="mx-auto max-w-3xl space-y-4">
    <title>Saved mail | MailVault</title>
    <h1>Saved mail</h1>
    <MailDetail emailId={emailId}/>
  </section>
}

function MailTable({ data, page, changePage, version, initialSelected, refreshList }) {
  const [selected, setSelected] = useState(initialSelected || null)
  const row = data.items.find(item => item.id === selected) || (selected === initialSelected && initialSelected ? null : data.items[0])
  const detailId = row?.id || selected || data.items[0]?.id
  const pages = Math.ceil(data.total / 25)
  if (!data.items.length && !detailId) return <div className="panel p-8 text-center">
    <h2 className="font-semibold">No saved mail matches these filters.</h2>
    <p className="muted mt-2">Change your filters or start a sync for the selected dates.</p>
    {page > 1 && <button className="outline-action mt-3" onClick={() => changePage(1)}>First page</button>}
  </div>
  return <div className="mail-grid">
    {!data.items.length ? <div className="panel p-8 text-center">
      <h2 className="font-semibold">No saved mail matches these filters.</h2>
      <p className="muted mt-2">Change your filters or start a sync for the selected dates.</p>
      {page > 1 && <button className="outline-action mt-3" onClick={() => changePage(1)}>First page</button>}
    </div> : <div className="panel min-w-0">
      <div className="overflow-auto" tabIndex={0} role="region" aria-label="Saved mail table">
        <table className="mail-table">
          <thead><tr><th>Subject &amp; Sender</th><th>Source mailbox</th><th>Folder</th><th>Server state</th><th>Files</th><th>Received (IST)</th></tr></thead>
          <tbody>{data.items.map(mail => <tr key={mail.id} data-selected={detailId === mail.id} onClick={() => setSelected(mail.id)}>
            <td>
              <button aria-pressed={detailId === mail.id} className="block text-left font-medium text-sm wrap-anywhere">{subject(mail)}</button>
              <span className="muted wrap-anywhere">{mail.fromName || mail.fromEmail}</span>
            </td>
            <td className="wrap-anywhere">{mail.source_mail || '—'}</td>
            <td>{folderName(mail)}</td>
            <td><span className={'pill whitespace-nowrap ' + (mail.wasUnread ? 'read-only' : 'checking')}>{unreadLabel(mail.wasUnread)}</span></td>
            <td className="font-mono text-xs whitespace-nowrap">{fileCounts(mail.fileCounts)}</td>
            <td className="font-mono text-xs whitespace-nowrap"><time dateTime={mail.receivedAt} title={dateTime.format(new Date(mail.receivedAt))}>{received.format(new Date(mail.receivedAt))}</time></td>
          </tr>)}</tbody>
        </table>
      </div>
      {pages > 1 && <footer className="flex items-center gap-3 justify-end p-3 text-xs">
        <button className="outline-action" disabled={page === 1} onClick={() => changePage(page - 1)}>Previous</button>
        Page {page} of {pages}
        <button className="outline-action" disabled={page >= pages} onClick={() => changePage(page + 1)}>Next</button>
      </footer>}
    </div>}
    <MailDetail emailId={detailId} fileCounts={row?.fileCounts} version={version} refreshList={refreshList}/>
  </div>
}

export default function Mails({ connection }) {
  const [params] = useSearchParams()
  const linkedId = params.get('id')
  const [preset, setPreset] = useState(linkedId ? 'All' : 'Today')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const [folder, setFolder] = useState('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [version, setVersion] = useState('')
  const [now, setNow] = useState(() => new Date())
  const dates = preset === 'Custom range' ? custom : presetDates(preset, now)
  const path = mailPath({ folder, page, query, dates })
  const resource = useResource(path, version)
  const data = resource.data
  const counts = data?.folderCounts
  useEffect(() => {
    document.title = title + ' | MailVault'
    window.scrollTo(0, 0)
    const updateDay = () => setNow(new Date())
    const timer = setInterval(updateDay, 30000)
    window.addEventListener('focus', updateDay)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', updateDay)
    }
  }, [])
  useEffect(() => {
    if (search === query) return
    const timer = setTimeout(() => { setQuery(search); setPage(1) }, 250)
    return () => clearTimeout(timer)
  }, [search, query])

  const filters = <div role="group" aria-label="Sync dates" className="segments">
    {presets.map(value => <button key={value} aria-pressed={value === preset}
      onClick={() => { setNow(new Date()); setPreset(value); setPage(1) }}>{value}</button>)}
  </div>
  const summary = counts ? counts.all.toLocaleString('en-IN') + (counts.all === 1 ? ' matching message. ' : ' matching messages. ') : ''
  return <section className="space-y-6">
    <SyncControls filters={filters} summary={summary} dates={dates} connection={connection} onProgress={setVersion}/>
    {preset === 'Custom range' && <div className="panel p-4 flex flex-wrap items-center gap-4">
      {['from','to'].map(key => <label className="text-sm" key={key}>
        {key === 'from' ? 'From' : 'To'}
        <input type="date" className="mail-input ml-2" value={custom[key]} onChange={event => {
          setCustom({ ...custom, [key]: event.target.value }); setPage(1)
        }}/>
      </label>)}
      <span className="muted text-xs">Both dates included (Asia/Kolkata)</span>
      {!validRange(dates) && <span role="status">Choose a start date and an end date on or after it.</span>}
    </div>}
    <div className="panel p-4 flex items-center flex-wrap justify-between gap-3">
      <div role="group" aria-label="Folders" className="segments">
        {folders.map(name => {
          const key = name.toLowerCase()
          return <button key={key} aria-pressed={folder === key} onClick={() => { setFolder(key); setPage(1) }}>
            {name}{counts && ' (' + counts[key].toLocaleString('en-IN') + ')'}
          </button>
        })}
      </div>
      <label className="relative w-full max-w-96">
        <Search size={15} className="absolute left-3 top-2 muted"/>
        <input type="search" aria-label="Search mail" className="mail-input w-full pl-9"
          value={search} onChange={event => setSearch(event.target.value)} placeholder="Search subject, sender or message ID..."/>
      </label>
    </div>
    {path && (resource.error ? <ErrorNotice resource={resource}/> : data
      ? <MailTable data={data} page={page} changePage={setPage} version={version} initialSelected={linkedId} refreshList={resource.reload}/>
      : <Loading label="mail"/>)}
  </section>
}
