export const apiBase = (import.meta.env?.VITE_API_BASE_URL || 'http://127.0.0.1:5000/api').replace(/\/+$/, '')
export const retryDelay = attempt => Math.min(2000 * 2 ** attempt, 30000)
export const sessionLost = 'mailvault-session-lost'
const mailboxKey = 'mailvault-mailbox'
const mailboxIds = ['primary', 'secondary', 'both']

function initialMailbox() {
  if (typeof window === 'undefined') return 'primary'
  const mailbox = new URLSearchParams(window.location.search).get('mailbox')
  if (mailboxIds.includes(mailbox)) return mailbox
  try {
    const saved = window.sessionStorage.getItem(mailboxKey)
    if (mailboxIds.includes(saved)) return saved
  } catch { /* The current page can still select a mailbox. */ }
  return 'primary'
}

let activeMailbox = initialMailbox()
export const currentMailbox = () => activeMailbox

export function selectMailbox(mailbox) {
  activeMailbox = mailboxIds.includes(mailbox) ? mailbox : 'primary'
  try {
    window.sessionStorage.setItem(mailboxKey, activeMailbox)
  } catch { /* The current page can keep the selection in memory. */ }
}

export function linkedMailPath(emailId) {
  return '/?' + new URLSearchParams({ mail: emailId, mailbox: activeMailbox }).toString()
}

export function apiUrl(path, mailbox = activeMailbox) {
  const shared = path === '/mailboxes' || path.startsWith('/auth/') ||
    path === '/departments' || path.startsWith('/departments/')
  const scope = !shared && mailboxIds.includes(mailbox) && mailbox !== 'primary' ? '/mailboxes/' + mailbox : ''
  return apiBase + scope + path
}

export async function apiFetch(path, { mailbox, ...options } = {}) {
  const response = await fetch(apiUrl(path, mailbox), { cache: 'no-store', credentials: 'include', ...options })
  if (response.status === 401 && !path.startsWith('/auth/')) {
    const body = await response.clone().json().catch(() => null)
    if (body?.error?.code === 'AUTH_REQUIRED') window.dispatchEvent(new window.Event(sessionLost))
  }
  return response
}

export function connectionState(ok, data) {
  if (ok && data?.connectionStatus === 'connected') return 'online'
  switch (data?.error?.code) {
    case 'OFFLINE': return 'offline'
    case 'WRONG_CREDENTIALS': return 'credentials'
    case 'DB_UNAVAILABLE': return 'database'
    case 'CONNECTION_LIMIT': return 'limit'
    default: return 'unavailable'
  }
}

export async function checkStatus(signal) {
  const response = await apiFetch('/status', { signal })
  return connectionState(response.ok, await response.json())
}
