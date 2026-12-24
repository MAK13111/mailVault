export const apiBase = (import.meta.env?.VITE_API_BASE_URL || 'http://127.0.0.1:5000/api').replace(/\/+$/, '')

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
  const response = await fetch(apiBase + '/status', { cache: 'no-store', signal })
  return connectionState(response.ok, await response.json())
}
