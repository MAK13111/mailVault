import path from 'node:path'
import { fork } from 'node:child_process'
import { Buffer } from 'node:buffer'
import fs from 'node:fs/promises'
import { isEntrypoint } from '../../utils/entrypoint.js'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const missingReader = 'Reader unavailable. Run npm run setup:extract.'

function length(text) {
  return Array.from(text).length
}

async function openPdf(file) {
  const { PDFParse } = require('pdf-parse')
  return new PDFParse({ data: await fs.readFile(file) })
}

async function readPdf(file) {
  const parser = await openPdf(file)
  try {
    const result = await parser.getText()
    return result.pages.map(page => page.text)
  } finally {
    await parser.destroy()
  }
}

async function openOcr(file) {
  const { createWorker } = require('tesseract.js')
  const langPath = path.join(path.dirname(require.resolve('@tesseract.js-data/eng')), '4.0.0_best_int')
  await fs.access(path.join(langPath, 'eng.traineddata.gz'))
  const parser = await openPdf(file)
  let worker
  try {
    worker = await createWorker('eng', 1, { langPath, cacheMethod: 'none', gzip: true })
  } catch (error) {
    await parser.destroy()
    throw error
  }
  return {
    async page(number) {
      const { pages } = await parser.getScreenshot({ partial: [number], scale: 3, imageBuffer: true, imageDataUrl: false })
      const { data } = await worker.recognize(Buffer.from(pages[0].data))
      return { text: data.text, confidence: data.confidence }
    },
    async close() {
      try { await worker.terminate() } finally { await parser.destroy() }
    }
  }
}

const readers = {
  pdf: readPdf, openOcr,
  async docx(file) {
    const result = await require('mammoth').extractRawText({ path: file, externalFileAccess: false })
    return result.value
  },
  async doc(file) {
    const WordExtractor = require('word-extractor')
    return (await new WordExtractor().extract(file)).getBody()
  }
}

async function pdfText(file, enabled, tools) {
  const pages = await tools.pdf(file)
  const output = []
  const scores = []
  let ocr
  try {
    for (const [index, page] of pages.entries()) {
      let value = page.trim()
      if (enabled && length(value) < 100) {
        ocr ||= await tools.openOcr(file)
        const result = await ocr.page(index + 1)
        value = result.text.trim() || value
        if (Number.isFinite(result.confidence)) scores.push(result.confidence)
      }
      output.push(value)
    }
    const result = { text: output.join('\n\n').trim(), method: ocr ? 'ocr' : 'pdf_text' }
    if (scores.length) result.ocrConfidence = scores.reduce((a, b) => a + b, 0) / scores.length
    if (!enabled && !result.text) throw Object.assign(new Error(), { code: 'OCR_DISABLED' })
    return result
  } finally {
    await ocr?.close()
  }
}

async function extract({ file, extension, ocrEnabled }, tools = readers) {
  if (!['pdf', 'doc', 'docx'].includes(extension)) throw new Error('Unsupported format')
  const result = extension === 'pdf' ? await pdfText(file, ocrEnabled, tools) :
    { text: (await tools[extension](file)).trim(), method: extension + '_text' }
  if (!result.text) throw Object.assign(new Error(), { code: 'NO_TEXT' })
  return { ...result, charCount: length(result.text) }
}

function reason(error) {
  if (['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND'].includes(error.code)) return missingReader
  if (error.code === 'ENOENT') return 'Stored file missing'
  if (error.code === 'OCR_DISABLED') return 'No readable text and OCR is disabled'
  if (error.code === 'NO_TEXT') return 'No readable text found'
  if (/password|encrypt/i.test(error.name + ' ' + error.message)) return 'Password-protected document'
  return 'Unable to read document. It may be corrupt or unsupported.'
}

function runReader(input) {
  return new Promise((resolve, reject) => {
    // A crash in a native PDF library must leave the API and extraction queue running.
    const child = fork(import.meta.filename, [], { execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
    let response
    child.once('message', result => { response = result })
    child.once('error', reject)
    child.once('exit', code => {
      if (code || !response) reject(new Error('Reader stopped'))
      else resolve(response)
    })
    child.send(input, error => { if (error) reject(error) })
  })
}

if (isEntrypoint(import.meta.url) && process.send) {
  process.once('message', async input => {
    let response
    try {
      response = { result: await extract(input) }
    } catch (error) {
      response = { error: reason(error) }
    }
    if (process.connected) process.send(response, () => process.disconnect())
  })
}
export { extract, reason, runReader, missingReader }
