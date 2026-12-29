import mongoose from 'mongoose'

const { Schema, model } = mongoose

const required = type => ({ type, required: true })
const choice = (values, initial) => ({
  ...required(String), enum: values.split(' '), default: initial
})
const count = { type: Number, min: 0, default: 0 }

const content = new Schema({
  fileId: required(String), text: { type: String, default: '' },
  method: choice('pdf_text ocr docx_text doc_text'),
  ocrConfidence: { type: Number, min: 0, max: 100 }, charCount: count, resumeEligible: Boolean,
  extractedAt: { type: Date, default: Date.now }
})
content.virtual('lowConfidence').get(function () {
  return this.method === 'ocr' && this.ocrConfidence != null && this.ocrConfidence < 50
})
content.set('toJSON', { virtuals: true })
content.index({ fileId: 1 }, { unique: true })

export default model('ExtractedContent', content, 'extracted_contents')
