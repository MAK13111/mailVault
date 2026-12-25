const path = require('node:path')

const documentTypes = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
}

function documentInfo(node) {
  const originalName = node.dispositionParameters?.filename || node.parameters?.name || ''
  const mimeType = (node.type || '').toLowerCase()
  const extension = path.extname(originalName).slice(1).toLowerCase() ||
    Object.keys(documentTypes).find(key => documentTypes[key] === mimeType)
  if (!Object.hasOwn(documentTypes, extension)) return null
  return { originalName, extension, mimeType, partId: node.part || '1' }
}

function parts(node) {
  if (!node) return []
  if (node.disposition === 'attachment' || documentInfo(node) || node.parameters?.name || node.dispositionParameters?.filename) {
    return [{ ...node, attachment: true }]
  }
  return node.childNodes?.length ? node.childNodes.flatMap(parts) : [node]
}

module.exports = { documentInfo, documentTypes, parts }
