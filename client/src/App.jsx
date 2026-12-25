import { useState } from 'react'
import { Link, Route, Routes } from 'react-router-dom'
import { ConnectionNotice } from './Resource'
import Dashboard from './Dashboard'
import Mails from './Mails'
import Attachments from './Attachments'
import Categories from './Categories'
import Resumes from './Resumes'
import Departments from './Departments'
import TopBar from './components/TopBar'

export default function App() {
  const [connection, setConnection] = useState('checking')
  return (
    <>
      <a href="#main" className="sr-only z-50 bg-(--surface) focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:p-2">Skip to content</a>
      <TopBar onConnection={setConnection} />
      <main className="workspace py-8 focus:outline-none" id="main" tabIndex={-1}>
        <ConnectionNotice state={connection}/>
        <Routes>
          <Route path="/" element={<Dashboard connection={connection} />} />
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
