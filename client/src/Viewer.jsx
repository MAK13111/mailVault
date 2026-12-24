import { useEffect, useRef, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { apiBase } from './connection'
import { request, lowConfidence, status } from './attachmentApi'

function Preview({ file }) {
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [url, setUrl] = useState('')
  const [ready, setReady] = useState(false)
  const frame = useRef(null)
  const raw = file.downloadStatus === 'done' && file.fileId && apiBase + '/files/' + encodeURIComponent(file.fileId)
  const type = file.extension
  useEffect(() => {
    if (!raw || type === 'doc') return
    const controller = new AbortController()
    const { signal } = controller
    let blobUrl
    async function load() {
      const response = await fetch(raw, { signal })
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
  }, [raw, type, attempt])
  const unavailable = !raw || type === 'doc'
  return <div className="viewer-pane bg-(--surface-container-low)">
    <div className="pane-heading">Original file preview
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
    <div className="pane-heading">Extracted text
      <button className="outline-action" disabled={!file.text} onClick={copyText}><Copy size={14}/><span aria-live="polite">{copy}</span></button>
    </div>
    {lowConfidence(file) && <p className="offline p-3 rounded-control" role="status">Low OCR confidence ({file.ocrConfidence}%). Check the original before using this text.</p>}
    <pre tabIndex={0} aria-label="Extracted text" className="text-output">{file.text || (status(file) === 'Queued' ? 'Waiting for extraction...' : 'No extracted text available.')}</pre>
  </div>
}

export default function Viewer({ file, path, refresh, badge }) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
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
        {file.method && <span className="pill read-only">{file.method === 'ocr' ? 'OCR' + (file.ocrConfidence == null ? '' : ' ' + file.ocrConfidence + '%') : 'Direct'}</span>}
      </div>
    </header>
    {(retryable || label === 'Rejected') && <div className="error flex items-center flex-wrap gap-4 px-6 py-3 wrap-anywhere" role="alert">
      {file.downloadError || file.extractionError || label}
      {retryable && <button disabled={busy} className="primary-action" onClick={retry}>
        {busy ? 'Retrying...' : download ? 'Retry download' : 'Retry extraction'}
      </button>}
      {failure}
    </div>}
    <div className="viewer-grid"><Preview key={file.fileId} file={file}/><TextPane file={file}/></div>
  </article>
}
