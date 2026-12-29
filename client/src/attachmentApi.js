import { apiFetch } from './connection.js'

export async function request(path, options) {
  const response = await apiFetch(path, options)
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    const fallback = response.status >= 500 ? 'Server temporarily unavailable.' : 'Request failed.'
    throw Object.assign(new Error(data?.error?.message || fallback), {
      code: data?.error?.code,
      status: response.status,
    })
  }
  return response.json()
}

export function status(file) {
  if (file.downloadStatus === 'failed') return 'Download failed'
  if (file.downloadStatus === 'rejected') return 'Rejected'
  if (file.downloadStatus === 'pending') return 'Downloading'
  if (file.extractionStatus === 'failed') return 'Extraction failed'
  return file.extractionStatus === 'extracted' ? 'Extracted' : 'Queued'
}

export function lowConfidence(file) {
  return file.method === 'ocr' && Number.isFinite(file.ocrConfidence) && file.ocrConfidence < 50
}

export const dateTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
})
