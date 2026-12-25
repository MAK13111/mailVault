function attachmentsFinished(attachments) {
  return attachments.every(file => ['failed', 'rejected'].includes(file.downloadStatus) ||
    (file.downloadStatus === 'done' && ['extracted', 'failed'].includes(file.extractionStatus)))
}

module.exports = { attachmentsFinished }
