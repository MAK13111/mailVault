import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { LockKeyhole, MailCheck, Moon, Sun } from 'lucide-react'
import Connection from './Connection'

const tabs = [['/', 'Dashboard'], ['/mails', 'All mails'], ['/attachments', 'Attachments & OCR']]

function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const Icon = dark ? Sun : Moon
  const label = dark ? 'Light' : 'Dark'
  function toggle() {
    const next = !dark
    document.documentElement.classList.toggle('dark', next)
    setDark(next)
    try {
      localStorage.setItem('mailvault-theme', next ? 'dark' : 'light')
    } catch {
      // The current tab still uses the selected theme when storage is disabled.
    }
  }
  return (
    <button type="button" className="theme-toggle" aria-label={'Switch to ' + label.toLowerCase() + ' mode'} onClick={toggle}>
      <Icon size={16} aria-hidden="true" />
      {label}
    </button>
  )
}

export default function TopBar({ onConnection }) {
  return (
    <header className="sticky top-0 z-30 border-b border-(--outline-variant) bg-(--surface-container-lowest) transition-colors">
      <div className="workspace flex flex-wrap items-center gap-x-4 gap-y-2 py-3 min-[960px]:h-16 min-[960px]:flex-nowrap min-[960px]:py-0">
        <Link to="/" className="flex shrink-0 items-center gap-2 text-base font-semibold min-[960px]:mr-4">
          <span className="grid size-8 place-items-center rounded-control bg-(--primary) text-(--on-primary)">
            <MailCheck size={17} aria-hidden="true" />
          </span>
          MailVault
        </Link>
        <nav aria-label="Primary" className="order-last flex w-full flex-wrap items-center gap-1 max-[400px]:text-xs min-[960px]:order-none min-[960px]:w-auto">
          {tabs.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} className="nav-item">{label}</NavLink>)}
        </nav>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 max-[540px]:contents">
          <div className="flex items-center gap-2 max-[540px]:order-2 max-[540px]:w-full">
            <span className="pill read-only"><LockKeyhole size={14} aria-hidden="true" />Read-only</span>
            <Connection onChange={onConnection} />
          </div>
          <div className="ml-auto flex"><ThemeToggle /></div>
        </div>
      </div>
    </header>
  )
}
