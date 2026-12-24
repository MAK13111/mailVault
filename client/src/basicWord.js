import { unzipSync, strFromU8 } from 'fflate'

// Offline fallback. Read only paragraph text, never linked files or embedded markup.
export function renderAsync(bytes, container) {
  const path = 'word/document.xml'
  const xml = unzipSync(new Uint8Array(bytes), {
    filter: entry => entry.name === path && entry.originalSize <= 12 * 1024 * 1024,
  })[path]
  if (!xml) throw new Error('Missing document text')
  const doc = new DOMParser().parseFromString(strFromU8(xml), 'application/xml')
  const paragraphs = Array.from(doc.getElementsByTagNameNS('*', 'p'))
  if (!paragraphs.length) throw new Error('No paragraphs')
  const note = document.createElement('small')
  note.textContent = 'Basic preview (text only)'
  container.append(note)
  for (const paragraph of paragraphs) {
    const p = document.createElement('p')
    p.textContent = Array.from(paragraph.getElementsByTagNameNS('*', 't'), t => t.textContent).join('')
    container.append(p)
  }
}
