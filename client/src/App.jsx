import { useCallback, useEffect, useState } from 'react'
import { Link, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom'
import { ConnectionNotice, useResource } from './Resource'
import { currentMailbox, selectMailbox, sessionLost } from './connection'
import { request } from './attachmentApi'
import Dashboard from './Dashboard'
import Mails, { LinkedMail } from './Mails'
import Attachments from './Attachments'
import Categories from './Categories'
import Resumes from './Resumes'
import Departments from './Departments'
import TopBar from './components/TopBar'
import AuthScreen from './components/AuthScreen'
import './analysis.css'

function Archive({ onSignedOut }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const mailId = params.get('mail')
  const [mailbox, setMailbox] = useState(currentMailbox)
  const mailboxList = useResource('/mailboxes')
  const [connection, setConnection] = useState('checking')
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')

  const changeMailbox = useCallback(id => {
    selectMailbox(id)
    setMailbox(id)
    setConnection('checking')
    navigate(id === 'both' ? '/mails' : '/', { replace: true })
  }, [navigate])

  useEffect(() => {
    selectMailbox(mailbox)
    const items = mailboxList.data?.items
    if (items?.length && !items.some(item => item.id === mailbox)) changeMailbox(items[0].id)
  }, [mailboxList.data, mailbox, changeMailbox])

  async function signOut() {
    setSigningOut(true)
    setError('')
    try {
      await request('/auth/logout', { method: 'POST' })
      onSignedOut()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <>
      <a href="#main" className="sr-only z-50 bg-(--surface) focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:p-2">Skip to content</a>
      <TopBar onConnection={setConnection} onSignOut={signOut} signingOut={signingOut}
        mailbox={mailbox} mailboxes={mailboxList.data?.items} onMailboxChange={changeMailbox} />
      <main className="workspace py-8 focus:outline-none" id="main" tabIndex={-1}>
        <ConnectionNotice state={connection}/>
        {error && <p role="alert" className="error mb-6 rounded-control p-4">{error}</p>}
        <Routes key={mailbox}>
          <Route path="/" element={mailId ? <LinkedMail emailId={mailId} /> : <Dashboard connection={connection} />} />
          <Route path="/mails" element={<Mails connection={connection} />} />
          <Route path="/attachments/:id?" element={<Attachments />} />
          <Route path="/categories" element={<Categories />} />
          <Route path="/resumes" element={<Resumes />} />
          <Route path="/departments" element={<Departments />} />
          <Route path="*" element={<div className="space-y-4"><title>Page not found | MailVault</title><h1>Page not found</h1><Link className="primary-action" to="/">Return to dashboard</Link></div>} />
        </Routes>
      </main>
    </>
  )
}

export default function App() {
  const [revision, setRevision] = useState(0)
  const auth = useResource('/auth/status', revision)
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1)
    window.addEventListener(sessionLost, refresh)
    return () => window.removeEventListener(sessionLost, refresh)
  }, [])

  if (auth.refreshing || !auth.data?.user) {
    return <AuthScreen key={String(auth.data?.accountExists)} resource={auth} />
  }
  return <Archive onSignedOut={auth.reload} />
}
