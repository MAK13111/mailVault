import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Copy, Download, ExternalLink } from 'lucide-react'
import { apiFetch, apiUrl } from './connection'
import { dateTime, request, lowConfidence, status } from './attachmentApi'
import { ErrorNotice, Loading, useResource } from './Resource'
import AttachmentSync from './components/AttachmentSync'

function MailPane({ emailId }) {
  const resource = useResource(emailId ? '/emails/' + encodeURIComponent(emailId) : null)
  const mail = resource.data
  return <div className="viewer-pane viewer-pane-mail" aria-label="Email content">
    <div className="pane-heading"><span>Email content</span>
      {emailId && <Link className="outline-action" to={'/mails?id=' + encodeURIComponent(emailId)}>
        <ExternalLink size={13} aria-hidden="true"/>Open in All mails
      </Link>}
    </div>
    {!emailId ? <p className="muted text-[13px]">Linked email unavailable.</p>
      : resource.error ? <ErrorNotice resource={resource}/>
      : !mail ? <Loading label="email content"/>
      : <>
        <div className="space-y-1 wrap-anywhere">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="pill read-only">{mail.folder === 'INBOX' ? 'Inbox' : mail.folder || 'Mail'}</span>
            {mail.receivedAt && <span className="muted font-mono">{dateTime.format(new Date(mail.receivedAt))} IST</span>}
          </div>
          <h3 className="text-sm font-semibold leading-snug">{mail.subject || '(No subject)'}</h3>
          <p className="muted text-xs">
            From: {mail.fromName ? mail.fromName + ' ' : ''}{mail.fromEmail || 'Unknown'}
          </p>
          {!!mail.toEmails?.length && <p className="muted text-xs">To: {mail.toEmails.join(', ')}</p>}
        </div>
        <div tabIndex={0} aria-label="Email body text" className="mail-body-output">
          {mail.bodyText || 'No plain text available.'}
        </div>
      </>}
  </div>
}

function Preview({ file }) {
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [url, setUrl] = useState('')
  const [ready, setReady] = useState(false)
  const frame = useRef(null)
  const filePath = file.downloadStatus === 'done' && file.fileId && '/files/' + encodeURIComponent(file.fileId)
  const raw = filePath && apiUrl(filePath)
  const type = file.extension
  useEffect(() => {
    if (!filePath || type === 'doc') return
    const controller = new AbortController()
    const { signal } = controller
    let blobUrl
    async function load() {
      const response = await apiFetch(filePath, { signal })
      if (!response.ok) throw new Error('File unavailable')
      const bytes = await response.arrayBuffer()
      if (signal.aborted) return
      blobUrl = URL.createObjectURL(new Blob([bytes], { type: type === 'pdf' ? 'application/pdf' : 'application/octet-stream' }))
      setUrl(blobUrl)
      if (type === 'docx') {
        const { renderAsync } = await import('word-renderer')
        if (signal.aborted) return
        const doc = frame.current.contentDocument
        await renderAsync(bytes, doc.body, doc.head, { inWrapper: false, ignoreWidth: true, renderAltChunks: false, useBase64URL: true })
      }
      if (!signal.aborted) setReady(true)
    }
    load().catch(() => { if (!signal.aborted) setError('Preview not available') })
    return () => {
      controller.abort()
      if (blobUrl) URL.revokeObjectURL(blobUrl)
    }
  }, [filePath, type, attempt])
  const unavailable = !raw || type === 'doc'
  return <div className="viewer-pane viewer-pane-preview">
    <div className="pane-heading"><span>Original file preview</span>
      {raw && <a className="outline-action" href={url || raw} download={file.originalName}><Download size={14}/>Download</a>}
    </div>
    {unavailable || error ? <div className="panel grid place-content-center gap-3 text-center grow">
      Preview not available
      {error && <button className="outline-action" onClick={() => { setError(''); setUrl(''); setAttempt(a => a + 1) }}>Retry preview</button>}
    </div> : <>
      {!ready && <p role="status">Loading preview...</p>}
      {type === 'pdf' && url && <iframe className="document" title="PDF preview" src={url + '#toolbar=0&navpanes=0&view=FitH'}/>}
      {type === 'docx' && <iframe key={attempt} className="document" title="DOCX preview" ref={frame}
        sandbox="allow-same-origin" srcDoc={'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data: blob:; base-uri \'none\'"><style>body{overflow-wrap:anywhere;padding:16px}img{max-width:100%}</style>'}/>}
    </>}
  </div>
}

function TextPane({ file }) {
  const [copy, setCopy] = useState('Copy text')
  async function copyText() {
    try {
      await navigator.clipboard.writeText(file.text)
      setCopy('Copied')
    } catch {
      setCopy('Copy failed. Select text manually.')
    }
  }
  return <div className="viewer-pane">
    <div className="pane-heading"><span>Extracted text</span>
      <button className="outline-action" disabled={!file.text} onClick={copyText}><Copy size={14}/><span aria-live="polite">{copy}</span></button>
    </div>
    {lowConfidence(file) && <p className="error p-3 rounded-control" role="status">Low OCR confidence ({file.ocrConfidence}%). Check the original before using this text.</p>}
    <pre tabIndex={0} aria-label="Extracted text" className="text-output">{file.text || (status(file) === 'Queued' ? 'Waiting for extraction...' : 'No extracted text available.')}</pre>
  </div>
}

export default function Viewer({ file, path, refresh, badge }) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [previewVersion, setPreviewVersion] = useState(0)
  const label = status(file)
  const download = label === 'Download failed'
  const retryable = download || label === 'Extraction failed'
  async function retry() {
    setBusy(true)
    setFailure('')
    try {
      await request(path + '/retry', { method: 'POST' })
      refresh()
      setBusy(false)
    } catch (error) {
      setFailure(error.message)
      setBusy(false)
    }
  }
  return <article className="panel">
    <header className="flex flex-wrap items-center gap-3 px-6 py-4">
      <h2 className="text-base font-semibold min-w-0 max-w-full wrap-anywhere">{file.originalName}</h2>
      {file.sha256 && <div className="flex flex-wrap items-center gap-2 muted text-xs font-mono min-w-0">
        <span title={file.storagePath} className="truncate max-w-56">{file.storagePath}</span>
        <details className="max-w-full"><summary className="cursor-pointer">SHA-256 {file.sha256.slice(0,12)}...</summary>
          <div className="wrap-anywhere mt-2">{file.storagePath}<br/>{file.sha256}</div>
        </details>
        <span>{file.mailCount} {file.mailCount === 1 ? 'mail' : 'mails'}</span>
      </div>}
      <div className="flex gap-2 ml-auto flex-wrap">{badge}
        {file.method && <span className={'pill ' + (file.method === 'ocr' && Number.isFinite(file.ocrConfidence) ? (file.ocrConfidence < 50 ? 'error' : file.ocrConfidence < 80 ? 'offline' : 'online') : 'read-only')}>{file.method === 'ocr' ? 'OCR' + (file.ocrConfidence == null ? '' : ' ' + file.ocrConfidence + '%') : 'Direct'}</span>}
      </div>
      {file.emailId && <AttachmentSync emailId={file.emailId} onFinished={result => {
        if (result?.available.includes(file.id)) setPreviewVersion(value => value + 1)
        refresh()
      }}/>}
    </header>
    {(retryable || label === 'Rejected') && <div className="error flex items-center flex-wrap gap-4 px-6 py-3 wrap-anywhere" role="alert">
      {file.downloadError || file.extractionError || label}
      {retryable && <button disabled={busy} className="primary-action" onClick={retry}>
        {busy ? 'Retrying...' : download ? 'Retry download' : 'Retry extraction'}
      </button>}
      {failure}
    </div>}
    <div className="viewer-grid"><MailPane emailId={file.emailId}/><Preview key={file.fileId + ':' + previewVersion} file={file}/><TextPane file={file}/></div>
  </article>
}
