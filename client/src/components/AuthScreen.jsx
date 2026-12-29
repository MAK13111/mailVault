import { useState } from 'react'
import { MailCheck } from 'lucide-react'
import { request } from '../attachmentApi'
import { ErrorNotice, Loading } from '../Resource'

export default function AuthScreen({ resource }) {
  const [accountCreated, setAccountCreated] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const creating = resource.data?.accountExists === false && !accountCreated
  const title = creating ? 'Create account' : 'Sign in'

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await request(creating ? '/auth/register' : '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      if (creating) setAccountCreated(true)
      const status = await request('/auth/status')
      if (!status.user) {
        setError('The browser could not keep your session. Open MailVault on the same site as its API.')
        return
      }
      resource.reload()
    } catch (failure) {
      if (failure.code === 'ACCOUNT_EXISTS') resource.reload()
      else setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <title>{resource.data ? title + ' | MailVault' : 'MailVault'}</title>
      <section className="panel w-full max-w-md space-y-5 p-6 sm:p-8" aria-label="MailVault account">
        <div className="flex items-center gap-2 text-base font-semibold">
          <span className="grid size-8 place-items-center rounded-control bg-(--primary) text-(--on-primary)">
            <MailCheck size={17} aria-hidden="true" />
          </span>
          MailVault
        </div>
        {resource.error ? <ErrorNotice resource={resource} /> : resource.refreshing || !resource.data
          ? <Loading label="account status" />
          : <>
            <div>
              <h1>{title}</h1>
              <p className="muted mt-1 text-sm">{creating ? 'Set up the owner account for this archive.' : 'Sign in to open your mail archive.'}</p>
            </div>
            <form className="space-y-4" onSubmit={submit}>
              <label className="block space-y-1 text-sm font-medium">
                <span>Email</span>
                <input className="analysis-input block w-full" name="email" type="email" autoComplete="username"
                  value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>Password</span>
                <input className="analysis-input block w-full" name="password" type="password"
                  autoComplete={creating ? 'new-password' : 'current-password'} value={password}
                  onChange={event => setPassword(event.target.value)} minLength={creating ? 12 : undefined}
                  maxLength={128} aria-describedby={creating ? 'password-length' : undefined} required />
              </label>
              {creating && <p id="password-length" className="muted text-xs">Use at least 12 characters.</p>}
              {error && <p role="alert" className="error rounded-control p-3 text-sm">{error}</p>}
              <button type="submit" className="primary-action w-full justify-center" disabled={busy}>
                {busy ? (creating ? 'Creating account…' : 'Signing in…') : title}
              </button>
            </form>
          </>}
      </section>
    </main>
  )
}
