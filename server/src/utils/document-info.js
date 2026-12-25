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

module.exports = { documentInfo, documentTypes }
