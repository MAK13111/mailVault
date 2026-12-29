const readyMail = { direction: 'received', $or: [
  { processingStatus: 'done' }, { processingStatus: 'failed', failureStage: 'attachment' },
] }

function attachmentsFinished(attachments) {
  return attachments.every(file => ['failed', 'rejected'].includes(file.downloadStatus) ||
    (file.downloadStatus === 'done' && ['extracted', 'failed'].includes(file.extractionStatus)))
}
export { attachmentsFinished, readyMail }
