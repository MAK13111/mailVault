const email = /[\p{L}\p{N}_.+%-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
const phone = /(?:\+\d{1,3}[ .()-]*)?(?:\(\d{2,4}\)|\d)[\d .()-]{5,}\d(?:\s*(?:ext\.?|x|#)\s*\d{1,6})?/gi

function mask(value) {
  if (typeof value !== 'string') return ''
  return value.replace(email, '[email]').replace(phone, match => {
    const digits = match.replace(/\D/g, '')
    if (digits.length < 7 || /^\d{4}-\d{2}-\d{2}$/.test(match)) return match
    return '[phone]'
  }).trim()
}

function maskedSlice(value, length) {
  const text = mask(value)
  // If truncation intersects a mask, omit the incomplete placeholder.
  return text.slice(0, length).replace(/\[(?:e(?:m(?:a(?:i(?:l)?)?)?)?|p(?:h(?:o(?:n(?:e)?)?)?)?)?$/, '')
}

function resumeInput(context) {
  return { text: maskedSlice(context.text, 6000), industries: maskedSlice(context.industries, 600),
    departments: (context.departments || []).filter(row => row.isActive).map(row => ({
      id: String(row._id), name: mask(row.name), description: mask(row.description),
      requiredSkills: (row.requiredSkills || []).map(mask),
    })) }
}

module.exports = { mask, resumeInput }
