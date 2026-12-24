import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, FileText, ChevronRight } from 'lucide-react'
import { dateTime, status } from './attachmentApi'
import Viewer from './Viewer'
import './attachments.css'

import { useResource, Loading, ErrorNotice } from './Resource'

function Status({ file }) {
  const label = status(file)
  const tone = label === 'Extracted' ? 'online' : label === 'Queued' || label === 'Downloading' ? 'checking' : 'error'
  return <span className={'pill whitespace-nowrap ' + tone}>{label}</span>
}

function List({ data, page }) {
  const navigate = useNavigate()
  if (!data.items.length) return <div className="panel p-8 text-center">
    <p className="mb-4">{page > 1 ? 'No files on this page.' : 'No attachments saved yet.'}</p>
    <Link className="primary-action" to={page > 1 ? '/attachments' : '/mails'}>
      {page > 1 ? 'First page' : 'Open all mails'}
    </Link>
  </div>
  const pages = Math.ceil(data.total / 25)
  return <div className="panel">
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Attachment table">
      <table className="file-table">
        <thead><tr><th>File</th><th>From</th><th>Received</th><th>Status</th></tr></thead>
        <tbody>{data.items.map(file => {
          const path = '/attachments/' + file.id + '?page=' + page
          return <tr key={file.id} onClick={event => {
            if (!event.target.closest('a')) navigate(path)
          }}>
            <td><Link className="flex items-center gap-3 font-semibold" to={path}>
              <FileText size={18} className="shrink-0 text-(--primary)" />
              <span className="wrap-anywhere">{file.originalName}</span>
            </Link></td>
            <td className="wrap-anywhere">{file.from}</td>
            <td>{dateTime.format(new Date(file.receivedAt))} IST</td>
            <td><div className="flex items-center justify-between gap-3"><Status file={file}/><ChevronRight size={16}/></div></td>
          </tr>
        })}</tbody>
      </table>
    </div>
    <footer className="flex flex-wrap items-center gap-3 px-5 py-3 text-xs">
      <span className="mr-auto">{data.total} {data.total === 1 ? 'attachment' : 'attachments'}</span>
      <button className="outline-action" disabled={page <= 1} onClick={() => navigate('?page=' + (page - 1))}>Previous</button>
      Page {page} of {pages}
      <button className="outline-action" disabled={page >= pages} onClick={() => navigate('?page=' + (page + 1))}>Next</button>
    </footer>
  </div>
}

export default function Attachments() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const n = Number(params.get('page'))
  const page = Number.isSafeInteger(n) && n > 0 ? n : 1
  const title = id ? 'Attachments & side-by-side viewer' : 'Attachments & OCR'
  const [revision, setRevision] = useState(0)
  const list = useResource('/attachments?page=' + page, revision)
  const path = id && '/attachments/' + encodeURIComponent(id)
  const detail = useResource(path, revision)
  const file = detail.data
  const choices = list.data?.items || []
  const inList = choices.some(item => item.id === id)
  useEffect(() => {
    document.title = title + ' | MailVault'
    window.scrollTo(0, 0)
  }, [title, page, id])
  useEffect(() => {
    if (!file || !['Queued', 'Downloading'].includes(status(file))) return
    const timer = setTimeout(() => setRevision(r => r + 1), 5000)
    return () => clearTimeout(timer)
  }, [file])
  return <section className="space-y-4">
    {id && <Link to={'/attachments?page=' + page} className="inline-flex items-center gap-2 font-medium text-(--primary)">
      <ArrowLeft size={16}/>Back to attachments
    </Link>}
    <div className="flex flex-wrap gap-4 items-center justify-between">
      <div><h1 className="md:text-[28px] md:leading-[34px]">{title}</h1>
        <p className="muted mt-1 text-[13px]">{id ? 'Compare the original document with its extracted text.' : 'Open a PDF, DOC or DOCX file to review its contents and extraction status.'}</p>
      </div>
      {id && inList && <label className="flex items-center gap-2 min-w-0 text-xs font-medium">Attachment
        <select className="file-select" value={id} onChange={event => navigate('/attachments/' + event.target.value + '?page=' + page, { replace: true })}>
          {choices.map(item => <option key={item.id} value={item.id}>{item.originalName} ({status(item)})</option>)}
        </select>
      </label>}
    </div>
    {list.error && (!id || !detail.error) && <ErrorNotice resource={list}/>}
    {!id && (list.data ? <List data={list.data} page={page}/> : !list.error && <Loading/>)}
    {id && (detail.error ? <ErrorNotice resource={detail}/> : file
      ? <Viewer badge={<Status file={file}/>} key={id} file={file} path={path} refresh={() => setRevision(r => r + 1)}/>
      : <Loading/>)}
  </section>
}
